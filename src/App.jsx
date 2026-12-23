import React from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import AuthCheckScreen from './components/AuthCheckScreen';
import Layout from './components/Layout';
import UserProvider from './components/UserProvider';
import LoginPage from './pages/LoginPage';
import { isAuthenticated } from './lib/auth';
import { defaultProtectedRoute, protectedScreens, publicScreens, superAdminScreens } from './lib/legacyScreens';
import { getCachedUser, useUser } from './lib/userStore';
import { canAccess, isSuperAdmin } from './lib/roles';
import { hasView as permHas } from './lib/permissions';
import { setFlash } from './lib/flash';
import ErrorBoundary, { RouteLoading } from './components/ErrorBoundary';
import useScrollToTop from './hooks/useScrollToTop';

// Every page is its own chunk, fetched the first time it is opened. Only the
// shell (sign-in, session check, layout) is in the entry bundle.
const CandidateDetailPage = React.lazy(() => import('./pages/CandidateDetailPage'));
const CatalogPage = React.lazy(() => import('./pages/CatalogPage'));
const InventoryPage = React.lazy(() => import('./pages/InventoryPage'));
const ExamAttemptReportPage = React.lazy(() => import('./pages/ExamAttemptReportPage'));
const ExamCreationWizardPage = React.lazy(() => import('./pages/ExamCreationWizardPage'));
const AdmissionWorkflowPage = React.lazy(() => import('./pages/AdmissionWorkflowPage'));
const BatchManagementPage = React.lazy(() => import('./pages/BatchManagementPage'));
const BatchDetailPage = React.lazy(() => import('./pages/BatchDetailPage'));
const BatchPerformancePage = React.lazy(() => import('./pages/BatchPerformancePage'));
const BunnyAdminPage = React.lazy(() => import('./pages/BunnyAdminPage'));
const ClassNotesPage = React.lazy(() => import('./pages/ClassNotesPage'));
const EbooksPage = React.lazy(() => import('./pages/EbooksPage'));
const DailyPracticePage = React.lazy(() => import('./pages/DailyPracticePage'));
const SyllabusCoveragePage = React.lazy(() => import('./pages/SyllabusCoveragePage'));
const ProgressReportsPage = React.lazy(() => import('./pages/ProgressReportsPage'));
const AudioRecallPage = React.lazy(() => import('./pages/AudioRecallPage'));
const CourseManagementPage = React.lazy(() => import('./pages/CourseManagementPage'));
const CourseViewPage = React.lazy(() => import('./pages/CourseViewPage'));
const CoursesListPage = React.lazy(() => import('./pages/CoursesListPage'));
const ExamListingPage = React.lazy(() => import('./pages/ExamListingPage'));
const FeedbackSummaryPage = React.lazy(() => import('./pages/FeedbackSummaryPage'));
const InstructorPayoutsPage = React.lazy(() => import('./pages/InstructorPayoutsPage'));
const InstructorPortfolioPage = React.lazy(() => import('./pages/InstructorPortfolioPage'));
const LeadsManagementPage = React.lazy(() => import('./pages/LeadsManagementPage'));
const LiveClassActivityPlannerPage = React.lazy(() => import('./pages/LiveClassActivityPlannerPage'));
const LiveClassSchedulerPage = React.lazy(() => import('./pages/LiveClassSchedulerPage'));
const SchedulesPage = React.lazy(() => import('./pages/SchedulesPage'));
const SchedulesListPage = React.lazy(() => import('./pages/SchedulesListPage'));
const MentorProfilesPage = React.lazy(() => import('./pages/MentorProfilesPage'));
const MentorSessionsPage = React.lazy(() => import('./pages/MentorSessionsPage'));
const LeaveTrackerPage = React.lazy(() => import('./pages/LeaveTrackerPage'));
const HostelFeePage = React.lazy(() => import('./pages/HostelFeePage'));
const WalletPage = React.lazy(() => import('./pages/WalletPage'));
const WalletLedgerPage = React.lazy(() => import('./pages/WalletLedgerPage'));
const EnrollmentsPage = React.lazy(() => import('./pages/EnrollmentsPage'));
const OrdersPage = React.lazy(() => import('./pages/OrdersPage'));
const DeliveryOrdersPage = React.lazy(() => import('./pages/DeliveryOrdersPage'));
const PaymentsPage = React.lazy(() => import('./pages/PaymentsPage'));
const RefundsPage = React.lazy(() => import('./pages/RefundsPage'));
const PayoutRequestsPage = React.lazy(() => import('./pages/PayoutRequestsPage'));
const CommerceReportsPage = React.lazy(() => import('./pages/CommerceReportsPage'));
const ExpensesPage = React.lazy(() => import('./pages/ExpensesPage'));
const ReconciliationPage = React.lazy(() => import('./pages/ReconciliationPage'));
const ScholarshipsPage = React.lazy(() => import('./pages/ScholarshipsPage'));
const ReferralsPage = React.lazy(() => import('./pages/ReferralsPage'));
const PyqAppPage = React.lazy(() => import('./pages/PyqAppPage'));
const PyqStoryAdsPage = React.lazy(() => import('./pages/PyqStoryAdsPage'));
const StaffPage = React.lazy(() => import('./pages/StaffPage'));
const StaffAttendancePage = React.lazy(() => import('./pages/StaffAttendancePage'));
const StaffLeavePage = React.lazy(() => import('./pages/StaffLeavePage'));
const PayrollPage = React.lazy(() => import('./pages/PayrollPage'));
const PracticeQuestionsPage = React.lazy(() => import('./pages/PracticeQuestionsPage'));
const QuestionBankPage = React.lazy(() => import('./pages/QuestionBankPage'));
const QuizAttemptReportPage = React.lazy(() => import('./pages/QuizAttemptReportPage'));
const QuizCreationPage = React.lazy(() => import('./pages/QuizCreationPage'));
const QuizListingPage = React.lazy(() => import('./pages/QuizListingPage'));
const RecapTestsPage = React.lazy(() => import('./pages/RecapTestsPage'));
const VideoContentPage = React.lazy(() => import('./pages/VideoContentPage'));
const LegacyScreenPage = React.lazy(() => import('./pages/LegacyScreenPage'));
const SurveyDashboardPage = React.lazy(() => import('./pages/SurveyDashboardPage'));
const StudentManagementPage = React.lazy(() => import('./pages/StudentManagementPage'));
const Student360Page = React.lazy(() => import('./pages/Student360Page'));
const AlumniPage = React.lazy(() => import('./pages/AlumniPage'));
const TestSeriesListPage = React.lazy(() => import('./pages/TestSeriesListPage'));
const WebContentManagerPage = React.lazy(() => import('./pages/WebContentManagerPage'));
const SocialPostsPage = React.lazy(() => import('./pages/SocialPostsPage'));
const SupportPage = React.lazy(() => import('./pages/SupportPage'));
const MessengerPage = React.lazy(() => import('./pages/MessengerPage'));
const ResidenceManagementPage = React.lazy(() => import('./pages/ResidenceManagementPage'));
const OfflineAttendancePage = React.lazy(() => import('./pages/OfflineAttendancePage'));
const AttendanceMappingPage = React.lazy(() => import('./pages/AttendanceMappingPage'));
const DefaultAttendanceLocationPage = React.lazy(() => import('./pages/DefaultAttendanceLocationPage'));
const AssetsPage = React.lazy(() => import('./pages/AssetsPage'));
const IcardGeneratorPage = React.lazy(() => import('./pages/IcardGeneratorPage'));
const LibraryPage = React.lazy(() => import('./pages/LibraryPage'));
const InstitutionalHolidaysPage = React.lazy(() => import('./pages/InstitutionalHolidaysPage'));
const TasksPage = React.lazy(() => import('./pages/TasksPage'));
const DailyDigestPage = React.lazy(() => import('./pages/DailyDigestPage'));
const AtRiskRadarPage = React.lazy(() => import('./pages/AtRiskRadarPage'));
const LoginAttemptsPage = React.lazy(() => import('./pages/LoginAttemptsPage'));
const ParentProfilesPage = React.lazy(() => import('./pages/ParentProfilesPage'));
const WhatsAppBotPage = React.lazy(() => import('./pages/WhatsAppBotPage'));
const EmailTemplatesPage = React.lazy(() => import('./pages/EmailTemplatesPage'));
const LandingPage = React.lazy(() => import('./pages/LandingPage'));
const DigitalSignagePage = React.lazy(() => import('./pages/DigitalSignagePage'));
const MobileAppSettingsPage = React.lazy(() => import('./pages/MobileAppSettingsPage'));
const FormsPage = React.lazy(() => import('./pages/FormsPage'));
const SettingsPage = React.lazy(() => import('./pages/SettingsPage'));
const PermissionsPage = React.lazy(() => import('./pages/PermissionsPage'));
const UserAccountsPage = React.lazy(() => import('./pages/UserAccountsPage'));
const LocationsPage = React.lazy(() => import('./pages/LocationsPage'));
const SyllabusPage = React.lazy(() => import('./pages/SyllabusPage'));
// Full-screen TV stage: only a signage screen opens it, so it (and the signage
// store it pulls in) stays out of the entry bundle.
const BrandingStagePage = React.lazy(() => import('./features/branding/BrandingStagePage'));

// /verify-token prints the raw session token, so it only exists in dev builds.
const MessageUsagePage = React.lazy(() => import('./pages/MessageUsagePage'));
const NotFoundPage = React.lazy(() => import('./pages/NotFoundPage'));
const VerifyTokenPage = import.meta.env.DEV
  ? React.lazy(() => import('./pages/VerifyTokenPage'))
  : null;

// The page behind each entry of superAdminScreens (lib/legacyScreens.js).
const SUPER_ADMIN_PAGES = {
  '/permission': PermissionsPage,
  '/user-accounts': UserAccountsPage,
  '/locations': LocationsPage,
  '/syllabus': SyllabusPage,
  '/message-usage': MessageUsagePage,
};

function ProtectedRoute({ screen, children }) {
  if (!isAuthenticated()) {
    return <Navigate to="/login" replace />;
  }
  // The live user once /auth/me has answered (so a change of permissions
  // takes effect without a reload), the cached copy until then.
  const ctx = useUser();
  const user = ctx?.user || getCachedUser();

  // Legacy role-based check (kept for backwards compat with roles.js)
  if (user?.role && !canAccess(user.role, screen.path)) {
    return <Navigate to={defaultProtectedRoute} replace />;
  }

  // RBAC permission gate. SUPER_ADMIN (perms === '*' or contains '*') bypasses.
  // Before /auth/me has ever answered for this account there is nothing to
  // check against, so the page renders and the API's own 403 is the guard.
  // Once it has answered (`permissionsLoaded`), the list is enforced even when
  // it is empty: an account with no permissions opens no gated page.
  const perms = user?.permissions;
  const permsKnown = Array.isArray(perms) && (perms.length > 0 || user?.permissionsLoaded === true);
  if (screen.viewPermission && permsKnown) {
    if (!permHas(perms, screen.viewPermission)) {
      setFlash?.({ type: 'error', title: 'Access denied', message: "You don't have access to this page" });
      return <Navigate to={defaultProtectedRoute} replace />;
    }
  }

  return children;
}

function SuperAdminRoute({ children }) {
  if (!isAuthenticated()) {
    return <Navigate to="/login" replace />;
  }
  const ctx = useUser();
  const user = ctx?.user || getCachedUser();
  const roles = Array.isArray(user?.roles) ? user.roles : [];
  const perms = Array.isArray(user?.permissions) ? user.permissions : [];

  // Identity from /me hasn't loaded yet — let the page render. The API will
  // 403 if the user truly isn't SUPER_ADMIN, same pattern as ProtectedRoute.
  if (!user?.permissionsLoaded && roles.length === 0 && perms.length === 0 && !isSuperAdmin(user)) {
    return children;
  }

  const sa = isSuperAdmin(user) || perms.includes('*');
  if (!sa) {
    setFlash({ type: 'error', title: 'Access denied', message: "You don't have access to this page" });
    return <Navigate to={defaultProtectedRoute} replace />;
  }
  return children;
}

export default function App() {
  useScrollToTop();

  function renderProtectedScreen(screen) {
    if (screen.path === '/candidate-profile') {
      return <StudentManagementPage />;
    }
    if (screen.path === '/candidate-detail') {
      return <CandidateDetailPage />;
    }
    if (screen.path === '/alumni') {
      return <AlumniPage />;
    }
    if (screen.path === '/student-360') {
      return <Student360Page />;
    }
    if (screen.path === '/courses-list') {
      return <CoursesListPage />;
    }
    if (screen.path === '/batch-performance') {
      return <BatchPerformancePage />;
    }
    if (screen.path === '/course-view') {
      return <CourseViewPage />;
    }
    if (screen.path === '/course-management') {
      return <CourseManagementPage />;
    }
    if (screen.path === '/catalog') {
      return <CatalogPage />;
    }
    if (screen.path === '/inventory') {
      return <InventoryPage />;
    }
    if (screen.path === '/video-content') {
      return <VideoContentPage />;
    }
    if (screen.path === '/bunny-admin') {
      return <BunnyAdminPage />;
    }
    if (screen.path === '/class-notes') {
      return <ClassNotesPage />;
    }
    if (screen.path === '/ebooks') {
      return <EbooksPage />;
    }
    if (screen.path === '/daily-practice') {
      return <DailyPracticePage />;
    }
    if (screen.path === '/syllabus-coverage') {
      return <SyllabusCoveragePage />;
    }
    if (screen.path === '/progress-reports') {
      return <ProgressReportsPage />;
    }
    if (screen.path === '/audio-recall') {
      return <AudioRecallPage />;
    }
    if (screen.path === '/orders') {
      return <OrdersPage />;
    }
    if (screen.path === '/delivery-orders') {
      return <DeliveryOrdersPage />;
    }
    if (screen.path === '/hostel-fee') {
      return <HostelFeePage />;
    }
    if (screen.path === '/wallet') {
      return <WalletPage />;
    }
    if (screen.path === '/wallet-ledger') {
      return <WalletLedgerPage />;
    }
    if (screen.path === '/enrollments') {
      return <EnrollmentsPage />;
    }
    if (screen.path === '/payments') {
      return <PaymentsPage />;
    }
    if (screen.path === '/refunds') {
      return <RefundsPage />;
    }
    if (screen.path === '/payout-requests') {
      return <PayoutRequestsPage />;
    }
    if (screen.path === '/commerce-reports') {
      return <CommerceReportsPage />;
    }
    if (screen.path === '/expenses') {
      return <ExpensesPage />;
    }
    if (screen.path === '/reconciliation') {
      return <ReconciliationPage />;
    }
    if (screen.path === '/scholarships') {
      return <ScholarshipsPage />;
    }
    if (screen.path === '/referrals') {
      return <ReferralsPage />;
    }
    if (screen.path === '/staff') {
      return <StaffPage />;
    }
    if (screen.path === '/staff-attendance') {
      return <StaffAttendancePage />;
    }
    if (screen.path === '/staff-leave') {
      return <StaffLeavePage />;
    }
    if (screen.path === '/payroll') {
      return <PayrollPage />;
    }
    if (screen.path === '/question-bank') {
      return <QuestionBankPage />;
    }
    if (screen.path === '/practice-questions') {
      return <PracticeQuestionsPage />;
    }
    if (screen.path === '/exam-listing') {
      return <ExamListingPage />;
    }
    if (screen.path === '/exam-creation-wizard') {
      return <ExamCreationWizardPage />;
    }
    if (screen.path === '/exam-attempt-report') {
      return <ExamAttemptReportPage />;
    }
    if (screen.path === '/quiz-listing') {
      return <QuizListingPage />;
    }
    if (screen.path === '/quiz-creation') {
      return <QuizCreationPage />;
    }
    if (screen.path === '/quiz-attempt-report') {
      return <QuizAttemptReportPage />;
    }
    if (screen.path === '/recap-tests') {
      return <RecapTestsPage />;
    }
    if (screen.path === '/test-series-list') {
      return <TestSeriesListPage />;
    }
    if (screen.path === '/mentor-profiles') {
      return <MentorProfilesPage />;
    }
    if (screen.path === '/mentor-sessions') {
      return <MentorSessionsPage />;
    }
    if (screen.path === '/instructor-portfolio') {
      return <InstructorPortfolioPage />;
    }
    if (screen.path === '/instructor-payouts') {
      return <InstructorPayoutsPage />;
    }
    if (screen.path === '/leads-management') {
      return <LeadsManagementPage />;
    }
    if (screen.path === '/pyq-app') {
      return <PyqAppPage />;
    }
    if (screen.path === '/pyq-story-ads') {
      return <PyqStoryAdsPage />;
    }
    if (screen.path === '/batch') {
      return <BatchManagementPage />;
    }
    if (screen.path === '/batch-detail') {
      return <BatchDetailPage />;
    }
    if (screen.path === '/admission-workflow') {
      return <AdmissionWorkflowPage />;
    }
    if (screen.path === '/web-content-manager') {
      return <WebContentManagerPage />;
    }
    if (screen.path === '/social-posts') {
      return <SocialPostsPage />;
    }
    if (screen.path === '/support') {
      return <SupportPage />;
    }
    if (screen.path === '/feedback-summary') {
      return <FeedbackSummaryPage />;
    }
    if (screen.path === '/live-class-scheduler') {
      return <LiveClassSchedulerPage />;
    }
    if (screen.path === '/schedules') {
      return <SchedulesPage />;
    }
    if (screen.path === '/schedule-list') {
      return <SchedulesListPage />;
    }
    if (screen.path === '/live-class-activity-planner') {
      return <LiveClassActivityPlannerPage />;
    }
    if (screen.path === '/survey-dashboard') {
      return <SurveyDashboardPage />;
    }
    if (screen.path === '/messenger') {
      return <MessengerPage />;
    }
    if (screen.path === '/residences') {
      return <ResidenceManagementPage />;
    }
    if (screen.path === '/leave-tracker') {
      return <LeaveTrackerPage />;
    }
    if (screen.path === '/offline-attendance') {
      return <OfflineAttendancePage />;
    }
    if (screen.path === '/attendance-mapping') {
      return <AttendanceMappingPage />;
    }
    if (screen.path === '/attendance-capture-location') {
      return <DefaultAttendanceLocationPage />;
    }
    if (screen.path === '/assets') {
      return <AssetsPage />;
    }
    if (screen.path === '/icard-generator') {
      return <IcardGeneratorPage />;
    }
    if (screen.path === '/library') {
      return <LibraryPage />;
    }
    if (screen.path === '/institutional-holidays') {
      return <InstitutionalHolidaysPage />;
    }
    if (screen.path === '/tasks') {
      return <TasksPage />;
    }
    if (screen.path === '/daily-digest') {
      return <DailyDigestPage />;
    }
    if (screen.path === '/at-risk') {
      return <AtRiskRadarPage />;
    }
    if (screen.path === '/login-attempts') {
      return <LoginAttemptsPage />;
    }
    if (screen.path === '/parent-profiles') {
      return <ParentProfilesPage />;
    }
    if (screen.path === '/whatsapp-bot') {
      return <WhatsAppBotPage />;
    }
    if (screen.path === '/email-templates') {
      return <EmailTemplatesPage />;
    }
    if (screen.path === '/landing') {
      return <LandingPage />;
    }
    if (screen.path === '/digital-signage') {
      return <DigitalSignagePage />;
    }
    if (screen.path === '/mobile-app-settings') {
      return <MobileAppSettingsPage />;
    }
    if (screen.path === '/forms') {
      return <FormsPage />;
    }
    if (screen.path === '/settings') {
      return <SettingsPage />;
    }

    return <LegacyScreenPage screen={screen} />;
  }

  return (
    <UserProvider>
      <ErrorBoundary>
      <React.Suspense fallback={<RouteLoading />}>
      <Routes>
        <Route path="/" element={<AuthCheckScreen />} />
        {publicScreens.map((screen) => {
          if (screen.path === '/verify-token') {
            // Developer utility that prints the raw session token: dev builds
            // only. The lazy import keeps the page out of the production bundle.
            if (!VerifyTokenPage) return null;
            return (
              <Route
                key={screen.path}
                path={screen.path}
                element={<React.Suspense fallback={null}><VerifyTokenPage /></React.Suspense>}
              />
            );
          }
          if (screen.path === '/login') {
            // If already authenticated, skip the login form and offer
            // "Continue as <name>" (the session check at the base URL).
            return (
              <Route
                key={screen.path}
                path={screen.path}
                element={
                  isAuthenticated()
                    ? <Navigate to="/" replace />
                    : <LoginPage screen={screen} />
                }
              />
            );
          }
          return <Route key={screen.path} path={screen.path} element={<LoginPage screen={screen} />} />;
        })}
        {superAdminScreens.map((screen) => {
          const Page = SUPER_ADMIN_PAGES[screen.path];
          return (
            <Route
              key={screen.path}
              path={screen.path}
              element={
                <SuperAdminRoute>
                  <Layout currentScreen={screen}>
                    <Page />
                  </Layout>
                </SuperAdminRoute>
              }
            />
          );
        })}
        {protectedScreens.map((screen) => (
          <Route
            key={screen.path}
            path={screen.path}
            element={
              <ProtectedRoute screen={screen}>
                <Layout currentScreen={screen}>
                  {renderProtectedScreen(screen)}
                </Layout>
              </ProtectedRoute>
            }
          />
        ))}
        {/* Full-screen TV branding stage — no Layout chrome. */}
        <Route path="/branding-stage" element={<BrandingStagePage />} />
        <Route path="*" element={<NotFoundRoute />} />
      </Routes>
      </React.Suspense>
      </ErrorBoundary>
    </UserProvider>
  );
}

// An address that is not a page: sign-in when signed out, otherwise a visible
// "Page not found" inside the console (it used to land silently on Home).
function NotFoundRoute() {
  if (!isAuthenticated()) return <Navigate to="/login" replace />;
  return (
    <Layout currentScreen={{ path: '', title: 'Page not found' }}>
      <NotFoundPage />
    </Layout>
  );
}
