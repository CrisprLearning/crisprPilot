# Pilot Portal: UI/UX and Frontend Audit

Audit date: 18 December 2026. Branch `draft-react`.

## How this audit was done

- **Source.** The React app in `src/` (React 19, React Router 7, Vite 7, plain CSS, no TypeScript, no ESLint config).
- **Running app.** The dev server on `localhost:5073` serves this same source. It talks to the stage API, and the audit browser had no stage session, so the audit ran the same source on the `web-local-api` launch config (`:5285`). That config talks to the local Laravel API (`127.0.0.1:3004`, MySQL `crispr_learning`, real and seeded demo records) and was signed in as a local Super Admin.
- **Coverage.** All 80 screens reachable from the sidebar or the profile menu were opened by an automated crawl at 1440×900. For each screen the crawl recorded:
  - console errors;
  - horizontal overflow;
  - heading structure;
  - tables and rows;
  - buttons and inputs;
  - inputs with no accessible name;
  - icon-only buttons with no name.
- **Visual review.** Twelve representative screens were reviewed by screenshot at desktop size (1440px), and Orders also at 1280px.
- **Design-system scan.** A code scan counted design-system usage: tokens, colours, font sizes, button families, modals, tables, icons and inline styles.
- **Not opened.** Detail and creation screens that need a record id (batch detail, course view, exam wizard and others) were reviewed in source and from the earlier QA notes in `docs/qa/`; they were not opened.
- **Not changed.** No writes were made to any record. No backend code or schema was touched.

Priority: **P0** blocks or misleads work, **P1** high impact, **P2** worthwhile, **P3** polish.
Complexity: **S** under a day, **M** 1–3 days, **L** over 3 days.

---

## 1. Navigation inventory

The sidebar has 13 groups and 73 screens (`src/lib/legacyScreens.js`, `NAV_GROUPS`). There are 13 more screens with no sidebar entry (detail, creation and report screens), 4 Super Admin screens in the profile menu, plus Home and Sign-in: **92 routes in all**.

| Group | Screens (sidebar label → route) |
|---|---|
| Home | Home `/landing` |
| Workspace | Tasks `/tasks` · Support Tickets `/support` · Daily Digest `/daily-digest` |
| Batches | Batch Management `/batch` · Schedules `/schedule-list` · Live Class Scheduler `/live-class-scheduler` · Offline Attendance `/offline-attendance` |
| Admissions | Leads `/leads-management` · Admission Workflow `/admission-workflow` · Enrollments `/enrollments` · Scholarships `/scholarships` · Referrals `/referrals` |
| Students | Students `/candidate-profile` · Student 360 `/student-360` · Parent Profiles `/parent-profiles` · Mentors `/mentor-profiles` · Mentor Sessions `/mentor-sessions` · Alumni `/alumni` · ID Card Generator `/icard-generator` |
| Content | Courses `/courses-list` · Video Library `/video-content` · Class Notes `/class-notes` · eBooks `/ebooks` · Audio Recall `/audio-recall` · Video Hosting `/bunny-admin` |
| Assessments | Test Series `/test-series-list` · Exams `/exam-listing` · Quizzes `/quiz-listing` · Recap Tests `/recap-tests` · Daily Practice `/daily-practice` · Question Bank `/question-bank` · Practice Questions `/practice-questions` |
| Insights | Batch Performance `/batch-performance` · At-Risk Radar `/at-risk` · Progress Reports `/progress-reports` · Syllabus Coverage `/syllabus-coverage` · Feedback `/feedback-summary` · Surveys `/survey-dashboard` |
| Staff | Staff `/staff` · Instructors `/instructor-portfolio` · Staff Attendance `/staff-attendance` · Staff Leave `/staff-leave` · Payroll `/payroll` · Instructor Payouts `/instructor-payouts` |
| Finance | Payments `/payments` · Hostel Fees `/hostel-fee` · Crispr Wallet `/wallet` · Vending Station Ledger `/wallet-ledger` · Refunds `/refunds` · Payout Requests `/payout-requests` · Expenses `/expenses` · Reconciliation `/reconciliation` · Commerce Reports `/commerce-reports` |
| Store | Catalog `/catalog` · Inventory `/inventory` · Orders `/orders` · Delivery Orders `/delivery-orders` |
| Marketing | Broadcast Messages `/messenger` · Social Posts `/social-posts` · Web Content Manager `/web-content-manager` · Forms `/forms` · Digital Signage `/digital-signage` |
| Campus | Residences `/residences` · Leave Tracker `/leave-tracker` · Library `/library` · Assets `/assets` · Institutional Holidays `/institutional-holidays` |
| Settings | Settings `/settings` · Mobile App Settings `/mobile-app-settings` · Email Templates `/email-templates` · WhatsApp Bot `/whatsapp-bot` · Login Attempts `/login-attempts` |
| Profile menu (Super Admin) | Roles & Permissions `/permission` · User Accounts `/user-accounts` · Locations `/locations` · Syllabus `/syllabus` |
| No sidebar entry | Batch `/batch-detail` · Schedule Calendar `/schedules` · Attendance Mapping `/attendance-mapping` · Default Attendance Location `/attendance-capture-location` · Student Details `/candidate-detail` · Course View `/course-view` · Course Management `/course-management` · Activity Planner `/live-class-activity-planner` · Quiz Creation `/quiz-creation` · Quiz Report `/quiz-attempt-report` · Exam Creation Wizard `/exam-creation-wizard` · Exam Report `/exam-attempt-report` · Branding stage `/branding-stage` (TV, no chrome) |

Each route is gated twice:

- by `viewPermission` (RBAC, `ProtectedRoute` in `src/App.jsx`);
- by the legacy role map in `src/lib/roles.js`.

The Super Admin routes use `SuperAdminRoute`. The audit ran as Super Admin, so no module was restricted. A restricted role was not exercised in this pass; `docs/qa/06-staff-access-shell.md` covers that.

---

## 2. Cross-cutting findings (affect most screens)

| # | Finding | Evidence | Priority | Complexity | Status |
|---|---|---|---|---|---|
| X1 | **Every page header is a dark teal gradient banner.** It has a 28px white title, competes with the page's own data and reads as a generic admin template. It was re-styled in about 20 page stylesheets plus inline styles, for example Leads. | 77 of 80 screens use `.page-header-section`. The banner comes from `dataTable.css:29`, with copies at `app.css:6554`, `13499`, and in page CSS files. | P1 | S (shared CSS) | Tried, then reverted: the owner prefers the existing banner and dark table head |
| X2 | **Page titles disagree with the sidebar** on 18 screens, so a user can't confirm they landed where they clicked. | "Exam Listing" vs Exams · "Student Management" vs Students · "Messenger" vs Broadcast Messages · "Bunny Admin" vs Video Hosting · "Feedbacks" (sidebar) · and 13 more. | P1 | S | **Implemented** |
| X3 | **Table heads are dark gradient bars with white uppercase text.** They carry more weight than the rows. Cells have 15px padding, which wastes laptop height. | `dataTable.css:292`; `.crispr-table` copies at `app.css:6818`, `7672`. | P1 | S | Tried, then reverted: the owner prefers the existing banner and dark table head |
| X4 | **No visible keyboard focus.** There is no global `:focus-visible` style, and many controls set `outline: none`. | Only five scoped `:focus-visible` rules in `app.css`. | P1 (accessibility) | S | **Implemented** |
| X5 | **Icon-only row-action (⋮) buttons have no accessible name.** A screen reader announces "button". | 23 source sites; about 10 per list page in the crawl. | P1 (accessibility) | S | **Implemented** |
| X6 | **List search boxes have no label**, only a placeholder. | 86 inputs across 68 files. | P1 (accessibility) | S | **Implemented** |
| X7 | **No `<h1>` on 78 of 80 screens.** The page title is an `<h2>`, so the heading outline starts at level 2. | Crawl: only Home and Messenger have an `h1`. | P2 | M (an `h1` needs a shared `PageHeader`; see D3) | Recommended |
| X8 | **Sidebar keeps every group it ever opened.** After a few moves it is longer than the screen, and the current section scrolls out of view. | `Layout.jsx`: `openGroups` only ever adds entries. | P2 | S | **Implemented** |
| X9 | **Tablet widths (769–1100px) keep the full 272px sidebar**, so tables are squeezed and summary tiles stack one per row. | Students at 820px: four tiles fill the first screen. | P2 | S | Out of scope: the portal is desktop only |
| X10 | **Wide tables run past the right edge at 1440px.** Actions or the last columns are clipped (Orders, Test Series, At-Risk, Refunds, Hostel Fees, Staff Attendance, Attendance Mapping). | `.students-table-container { overflow: visible }` is deliberate, so ⋮ menus aren't clipped. Test Series also scrolls the whole page sideways. | P1 | M | Partly. Denser cells (X3) reduce it; the full fix needs row menus in a portal, then `overflow-x: auto` (see D5). |
| X11 | **Off-brand decoration.** Exams and the exam report use purple, pink and cyan gradient icon discs; stat cards lift on hover though most are not clickable. | `app.css:4960`, `9110`. | P3 | S | **Implemented** on the two pages that use them |
| X12 | **Filter overload.** Orders has 11 filters on three rows before the first row of data; At-Risk has 8 and Leads 6. | Screenshots `store-orders-1440`, `insights-at-risk-1440`. | P2 | M | Recommended: keep 3 primary filters plus a "More filters" popover with a count badge, and remember filters per user. |
| X13 | **Stat tiles everywhere, often redundant with the filter.** Leads shows 7 tiles that wrap with one orphan; the Students tiles repeat counts the status filter gives. | Screenshot `admissions-leads-1440`. | P2 | M | Recommended: at most 4 tiles; each must filter the list when clicked (Exams already does). |
| X14 | **No breadcrumbs or back links on detail screens** (Batch, Student Details, Course View, reports). Users rely on the browser Back button. | 0 breadcrumb components. | P2 | M | Recommended |

## 3. Design-system and architecture findings

| # | Finding | Numbers | Priority | Complexity | Status |
|---|---|---|---|---|---|
| D1 | **Almost no design tokens.** `:root` had 10 colour tokens and no type, spacing, radius, shadow, focus or z-index tokens. | 1,217 distinct literal colours. Brand teal is typed as `#006073` 874 times vs `var(--brand)` 294 times. Three grey scales are mixed (Bootstrap, Tailwind slate, Tailwind gray). | P1 | S to add, L to adopt | **Token layer added** (`src/styles/tokens.css`); adoption is ongoing |
| D2 | **Type scale has drifted.** | 57 CSS font sizes and 73 inline. Half-pixel sizes (12.5, 13.5, 11.5px) account for 370 uses. | P2 | L | Scale defined in tokens; migrate page by page |
| D3 | **No shared `PageHeader`, `Pagination`, `EmptyState`, `Skeleton` or `Table` components.** The same markup is copy-pasted. | Header markup in 81 files; 4 `Pagination` copies; 2 `EmptyState`; skeleton markup in 68 files. | P2 | M | Recommended: the header styling is now centralised (`system.css`); extract the components next |
| D4 | **At least 15 button families**: `legacy-btn` (1,585 uses, the de facto standard), `page-action-button`, Bootstrap `btn btn-*`, `crispr-btn`, `cm-btn`, `st-btn`, `cat-btn`, `cd-btn`, `loc-btn`, `syl-btn` and others. | about 190 button selectors | P2 | L | Recommended: `legacy-btn` (rename to `btn` later) as the only family |
| D5 | **Two modal families** (`legacy-modal-*`, `crispr-modal-*`) and 10 one-off overlays. | | | | |
| | Escape works through one global handler keyed on class names (`lib/escapeClose.js`). | | | | |
| | No focus trap anywhere, and focus is not restored on close. | | | | |
| | Toasts (z-index 30) sit under modals (9999). | | P1 (accessibility) | M | Recommended: one `Modal`/`Drawer` primitive with a focus trap and portal, used by `confirmDialog` too |
| D6 | **Icons from three sources.** `<Icon>` maps Themify (`ti-*`) and Font Awesome (`fa-*`) class names to Lucide SVGs, but both icon fonts and three Bootstrap 3 stylesheets (about 780 KB) are still loaded by `app.html` and `index.html`. | 3,349 `ti` and 128 `fa` class strings | P2 (performance) | M | Recommended: map the remaining names, then drop the fonts |
| D7 | **Inline styles.** | 3,380 `style={{` in 134 files; top offenders: Digital Signage 461, Schedules 290, Exam Wizard 178. | P3 | L | Recommended: move to classes when a page is next touched |
| D8 | **Very large page components** that will be hard to change safely: Digital Signage 3,995 lines, Schedules 3,806, Offline Attendance 2,629, Course Management 2,538, Residences 2,438. `app.css` is 18,636 lines. | | P3 | L | Recommended: split by tab or panel |
| D9 | **Labels not tied to inputs.** 675 `<label>`s but only 46 `htmlFor`. Most are wrapping labels, which work, but many float-label patterns don't. | | P2 | M | Recommended: a shared `Field` wrapper |
| D10 | **The `search-input` class is reused for non-search fields** (password, number and table-cell inputs). This makes it unsafe to style or label search boxes by class. | Exam Wizard, Home's password form, Residences | P3 | S | Documented; avoided in the labelling change |

What is already good:

- Pages are lazy-loaded (one chunk each).
- Toasts are consistent: 0 `alert`/`confirm`/`prompt` calls.
- `confirmDialog` is used everywhere for destructive confirmation.
- Most selects already use the shared `<Select>`.
- Every screen loads with **zero console errors**.
- Error boundaries keep the shell usable if a page crashes.
- The idle logout and the unsaved-changes guard (`leaveGuard`) work.
- Phone widths have a real off-canvas sidebar.

---

## 4. Module-by-module observations

Columns: screen; purpose and main user; observations; recommendation; priority.

### Home and shell

| Screen | Observations | Recommendation | P |
|---|---|---|---|
| Home `/landing` | Good operational intent: My Day lists overdue and due tasks and approvals waiting on me, with Needs Attention below. Pinned pages are large tiles: one pin takes a 130px card. The "Needs Attention" rows show "Loading…" for several seconds below the fold. The clock card is decorative. | Put Needs Attention beside My Day above the fold; make pins compact chips; drop the big clock in favour of today's schedule count. | P2 |
| Sidebar | 13 groups, each with an icon. Pins are drag-reorderable. A ⌘K Spotlight search exists and is the fastest way to move. Groups never auto-close (X8). No count badges (pending approvals, unread tickets). | Accordion (done). Add count badges to Support, Refunds and Leave approvals. | P2 |
| Profile menu | Holds four Super Admin screens (Roles & Permissions, User Accounts, Locations, Syllabus) that most admins would look for under Settings. | List them under the Settings group for Super Admins. | P2 |

### Workspace

| Screen | Observations | P |
|---|---|---|
| Tasks | Clean empty state. The header kebab ("⋯" FAB) hides the main action. | P3 |
| Support Tickets | Inbox / Open Tickets / Reports tabs. The two-pane inbox is the right pattern. The "Show Pending Only" toggle wraps onto two lines at 1440px. | P3 |
| Daily Digest | 7 tables and 7,100px tall: one long scroll. | Collapsible sections with counts, or tabs. P2 |

### Batches

| Screen | Observations | P |
|---|---|---|
| Batch Management | Dense, useful rows: capacity, waiting-for-access, linked courses, class teachers. Row height varies a lot (3–5 lines). The header actions sit behind a single yellow ⋯ FAB. | Show "Create Batch" as a visible primary button; the FAB pattern hides the most common action on about 25 pages. P1 |
| Schedules / Live Class Scheduler / Offline Attendance | Offline Attendance is 5,400px tall with 50 rows on one page. | Default to 20 rows per page. P3 |

### Admissions

| Screen | Observations | P |
|---|---|---|
| Leads | 7 stat tiles (one orphan on a second row), 6 filters, and a dense, good table with due-date flags. The header was built with inline styles. | Header moved to the shared classes (done); trim tiles to 4 (X13). P2 |
| Admission Workflow, Enrollments, Scholarships, Referrals | Consistent table pages. | — |

### Students

| Screen | Observations | P |
|---|---|---|
| Students | The list shows full UUIDs under each name, which is noise. Email and mobile wrap onto two lines ("+91" alone on a line). The four tiles repeat what the filter gives. | Show the short student code (`STORY-001`) and hide the UUID behind copy; keep mobile on one line. P2 |
| Student 360 | Search-first, empty until a student is picked. Good. | — |
| Mentors, Mentor Sessions, Alumni, Parent Profiles, ID Card Generator | Standard list pages; titles now match the sidebar. | — |

### Content and Assessments

| Screen | Observations | P |
|---|---|---|
| Courses, Video Library, Class Notes, eBooks, Audio Recall | Consistent. Video Hosting was titled "Bunny Admin", a vendor name; now fixed. | — |
| Test Series | The table is wider than the page at 1440px, so the whole page scrolls sideways and Actions is clipped (X10). | P1 |
| Exams, Quizzes | Clickable stat tiles filter the list, which is the right pattern. Gradient icons have been replaced. | — |
| Question Bank, Practice Questions | OK. | — |

### Insights

| Screen | Observations | P |
|---|---|---|
| At-Risk Radar | 8 filters on two rows; the table overflows right (Owner column). Strong concept: every flag has an owner and an action. | P2 |
| Syllabus Coverage | 4,300px tall; 560 elements past the right edge (wide matrix, no contained scroll). | Contain the matrix in its own horizontal scroller with a sticky first column. P2 |
| Progress Reports, Feedback, Surveys, Batch Performance | OK. No issues found. | — |

### Staff

| Screen | Observations | P |
|---|---|---|
| Staff Attendance | Month grid of 298 buttons that overflows right. | Sticky name column and contained scroll. P2 |
| Staff, Instructors, Staff Leave, Payroll, Instructor Payouts | Standard. | — |

### Finance and Store

| Screen | Observations | P |
|---|---|---|
| Orders | 11 filters on three rows (X12). The "Collected" tile's value is cut off (₹65,67,850.11 in a fixed-width tile). The table overflows right. | P1 |
| Payments, Refunds, Payout Requests, Expenses, Reconciliation, Commerce Reports | Consistent. Refunds overflows slightly. Commerce Reports was titled differently from its sidebar entry "Reports"; both are now "Commerce Reports". | P3 |
| Hostel Fees | The table overflows right (430 elements). | P2 |
| Catalog, Inventory, Delivery Orders | OK. | — |

### Marketing, Campus, Settings, Super Admin

| Screen | Observations | P |
|---|---|---|
| Broadcast Messages | The page was titled "Messenger" under the sidebar entry "Broadcast Messages"; now aligned. | — |
| Digital Signage | The largest file (4,000 lines, 461 inline styles). | P3 |
| Residences, Library, Assets | Assets overflows right by design (wide table in its own scroller); Residences has many unlabelled inline inputs (house blueprint grid, now labelled). | P3 |
| Settings | Left section nav plus a form, with Save / Discard and a "no changes to save" state. This is the best form pattern in the portal and should be the model for others. | — |
| WhatsApp Bot | 4,100px single page. | Sectioned nav like Settings. P3 |
| Roles & Permissions | A 114-row × 230-checkbox matrix. Works, but needs a sticky header row and column. | P2 |

---

## 5. Responsive behaviour

The portal is designed for desktop use (1280px and wider). Tablet and phone widths are out of scope and were not changed; the existing `responsive.css` is untouched.

| Width | Result |
|---|---|
| 1440 | No page scrolls sideways except where a wide table runs past the edge (X10). |
| 1280 | More tables overflow (X10). The Orders "Collected" amount was cut off; now fixed. |

## 6. Accessibility summary

| Area | Finding |
|---|---|
| Fixed | Global focus ring. Names on ⋮ buttons and search boxes. Labelled house-code inputs in Residences. |
| Still open | No `h1` (X7). No modal focus trap and no focus restore (D5). Toasts hidden under modals. Colour-only status in some places: the Batch "Active" dot has text, but some attendance cells are colour only. About 630 labels not programmatically tied (D9). |
| Good | `aria-expanded` on sidebar groups. `inert` on collapsed groups. `aria-keyshortcuts` on search. Escape closes dialogs and the mobile nav. |
