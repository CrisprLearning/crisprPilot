# Pilot Portal UX: Implementation Tracker

Last updated 18 December 2026. Companion to `PILOT_PORTAL_UI_UX_AUDIT.md` (findings X1–X14, D1–D10), `PILOT_PORTAL_DESIGN_SYSTEM.md` and `PILOT_PORTAL_WORKFLOW_AUDIT.md` (W1–W9).

## Executive summary

| | |
|---|---|
| Modules (sidebar groups) discovered | 13 groups plus Home, the profile-menu Super Admin area and 13 screens with no sidebar entry |
| Routes discovered | 92: 73 sidebar, 13 detail/creation/report, 4 Super Admin, Home, Sign-in |
| Screens audited in the browser | 80, by automated crawl at 1440×900, twice (baseline and regression). 12 were also reviewed by screenshot; Orders was also checked at 1280px. The portal is designed for desktop (1280px and wider); tablet and phone widths are out of scope. |
| Screens audited from source only | 12 detail/creation screens that need a record id |
| Restricted modules | None for the Super Admin used. Restricted roles were not exercised in this pass. |
| Console errors | 0 on all 80 screens, before and after |
| Critical issues (P1) | X1 banner headers · X2 title mismatches · X3 heavy table heads · X4 no focus indicator (a legacy `outline: 0 !important`) · X5/X6 unnamed controls · X10 tables clipped at the right edge · D1 no tokens · D5 dialogs without a focus trap · W1 Student Details opens in a new tab with no URL id · W3 primary actions hidden in ⋯ menus |
| Implemented | 8 changes (list below). Header and table-head restyling was tried and reverted at the owner's request; the teal banner and dark table head stay. |
| Build | `vite build` passes (built to the scratchpad, not to the tracked `dist-react/`) |
| Unit tests | `npm run test:web`: 71 / 71 pass |
| Lint / type check | The project has no ESLint config or TypeScript, so there is nothing to run. The build is the compile check. |
| Functional verification | Browser-verified on the local API. All 80 screens render with no console errors. Row menus open and close. A dialog opens and closes with Escape. The sidebar accordion works. The focus ring shows on Tab. All Orders tile values fit at 1440 and 1280px. No records were written. |

## Implemented changes

| # | Change | Finding | Files | Verified |
|---|---|---|---|---|
| 1 | **Design-token layer.** Colour (brand, neutrals, five semantic triples), type scale, spacing, radius, elevation, focus, motion, z-index and layout tokens. The ten existing tokens keep their names and values. | D1 | `src/styles/tokens.css` (new), `src/main.jsx` | Build; computed values in browser |
| 2 | **System layer.** One place for shared cross-page rules, loaded last and anchored on `main.content`. It holds the focus ring and the Orders tile fix only; page headers and table heads keep their existing styling. | X4, X11 | `src/styles/system.css` (new), `src/main.jsx` | 80-screen crawl |
| 3 | **Keyboard focus ring** on every interactive element. It overrides the legacy Bootstrap `:focus { outline: 0 !important }` loaded by `index.html` / `app.html`. | X4 | `system.css` | Tab through Students: 2px teal ring visible (screenshot `shell-keyboard-focus-ring.png`) |
| 4 | **Page titles match the sidebar** (17 headers). The sidebar "Feedbacks" became "Feedback" and "Reports" became "Commerce Reports"; this also changes the browser tab title and Spotlight results. | X2 | 16 page files, `permissions/UsersTab.jsx`, `src/lib/legacyScreens.js` | Header crawl |
| 5 | **Leads summary tiles** fit on one row (no orphan tile). The header keeps its banner; only its title changed to "Leads". | X13 | `LeadsManagementPage.jsx` | Screenshot; Add New Lead dialog opens and closes |
| 6 | **Accessible names.** `aria-label="Row actions"` and `aria-haspopup="menu"` on 23 ⋮ row-menu buttons. Search boxes labelled from their placeholder (86 inputs). Residences house-code cells labelled per row. Inputs already inside a visible `<label>`, and non-search fields that reuse `.search-input`, were left alone. | X5, X6, D10 | 66 files under `src/pages` and `src/components` | `find "Row actions"`: 10 on Students; build |
| 7 | **Sidebar accordion.** Entering a section folds the groups opened along the way; a group opened by hand stays open until you change section. | X8 | `src/components/Layout.jsx` | Batches → Students → Orders: one group open each time |
| 8 | **Brand-consistent stat icons.** The purple, pink and cyan gradient discs on Exams and the exam report became tinted semantic tiles. On Orders, the "Collected" tile gets a wider share of the row (desktop only) so the amount is no longer cut off, at full size. | X11 | `src/styles/app.css`, `system.css` | Screenshot; every Orders tile value fits at 1440 and 1280px (`scrollWidth ≤ clientWidth`), 24px |

Also changed: `.gitignore` now ignores `docs/ui-audit/screenshots/`.

## Screenshots

Stored locally in `docs/ui-audit/screenshots/before/` and `.../after/`, named `<module>-<screen>-<width>.jpg`. The "after" set predates the header and table-head revert and the desktop-only scope, so it no longer matches the code; retake it before sharing.

**They are git-ignored on purpose.** This repository is public (GitHub Pages serves `draft-react`), and the screenshots show student names, emails and phone numbers from the local database. Share them privately if needed.

## Outstanding work (prioritised)

| P | Item | Finding | Size | Notes |
|---|---|---|---|---|
| P1 | Student Details addressable by URL (`?id=`), opened in the same tab | W1 | M | Frontend only. Owner to confirm the same-tab behaviour. |
| P1 | Visible primary action instead of the ⋯ FAB on about 25 pages (Batch Management first) | W3 | S each | `HeaderActions` could promote its first item to a button |
| P1 | Row menus in a portal, so wide tables can use `overflow-x: auto` (Orders, At-Risk, Hostel Fees, Refunds, Staff Attendance, Syllabus Coverage) | X10 | M | `.students-table-container { overflow: visible }` is kept today so menus are not clipped |
| P1 | One `Modal`/`Drawer` primitive with a focus trap, focus restore and a portal; toasts above modals | D5 | M | Merges the `legacy-modal-*` and `crispr-modal-*` families |
| P2 | Filter disclosure: 3–4 inline, the rest under "More filters (n)"; remember filters per user | X12, W6, W7 | M | Orders, At-Risk, Leads |
| P2 | Shared `PageHeader` component (gives an `h1`), `Pagination`, `EmptyState`, `Skeleton` | X7, D3 | M | The styling is already central in `system.css` |
| P2 | Summary tiles: at most 4, each clickable as a filter | X13 | M | |
| P2 | Home: Needs Attention beside My Day; add At-risk and approval counts; compact pins | W9 | M | |
| P2 | Students list: short code instead of UUID; mobile number on one line | W1 | S | |
| P2 | Move the Super Admin screens from the profile menu into the Settings group | Sidebar | S | |
| P2 | Map the remaining icon names, then drop the Font Awesome / Themify fonts and the Bootstrap 3 sheets (about 780 KB) | D6 | M | Also removes the `outline: 0 !important` at its source |
| P2 | Shared `Field` wrapper with `id`/`htmlFor`, required marker and inline error | D9 | M | |
| P3 | Adopt tokens in page CSS (874 literal `#006073`, three grey scales) and the type scale | D1, D2 | L | Migrate a page whenever it is next edited |
| P3 | Collapse one-off button families into `legacy-btn` | D4 | L | |
| P3 | Split the five pages over 2,400 lines; move inline styles to classes | D7, D8 | L | |

## Notes for reviewers

- **What did not change:** no API endpoints, payloads, permissions, business rules or backend code. Every change is presentation, accessible names, titles, or the sidebar's open/close behaviour.
- **QA docs:** the historical QA notes in `docs/qa/` still quote the old titles ("Exam Listing", "Student Management", "Feedbacks") and were not rewritten.
- **Override pattern:** `system.css` uses `!important` only where a page or the legacy theme already does: the legacy focus reset. Each such rule is commented. Remove a rule when the page-scoped copy it overrides is deleted.
- **Scope:** desktop only (1280px and wider). Nothing added targets tablet or phone widths; the existing responsive CSS is untouched.
- **Running it:** the dev server on `:5073` points at stage. To reproduce this audit against local data, use the `web-local-api` launch config (`:5285`).

## Functional pass: buttons and features (19 December 2026)

Every list screen (80) and the main detail screens (batch page, Student Details, Student 360, course view, exam report, exam wizard) were driven in the browser against the local API: tabs, header actions, the first row's menu and each of its items, row links, summary tiles, sort, search and pagination. All write requests were blocked in the page, so nothing was saved. Not covered: saving forms, uploads, the contents of downloads, sending email, and roles other than Super Admin.

No screen logged a console error or a failed read on load.

| # | Screen | Glitch | Status |
|---|---|---|---|
| F1 | Mentor Sessions | "End Room" ended a live room at once, with no confirmation. | Fixed: asks first (`MentorSessionsPage.jsx`) |
| F2 | Refunds | A refund whose payment has no order showed an empty "Order" link that opened "Could not load this order" (404 on `orders/fee/0`). | Fixed: the link is hidden when there is no order (`RefundsPage.jsx`) |
| F3 | Any screen | A confirmation dialog stayed on screen after browser Back / Forward, over the next page. | Fixed: Back / Forward dismisses it (`DialogHost.jsx`); the unsaved-changes guard on the exam wizard still works |
| F4 | Leads | Editing a lead with no email logged a React warning (`value` null). | Fixed (`LeadsManagementPage.jsx`) |
| F5 | Residences | A search with no match said "Add your first residence". | Fixed: says nothing matches the search (`ResidenceManagementPage.jsx`) |

Second round (same day), also fixed:

| # | Screen | Glitch | Status |
|---|---|---|---|
| F6 | Exams, Referrals, Delivery Orders, Social Posts | "Duplicate Exam", "Reopen", "Start Processing" / "Mark Completed" and "Mark as posted" acted at once. | Fixed: each asks first. Checked in the browser: no request is sent until confirmed. |
| F7 | Class Notes, Audio Recall, Inventory | "Hide from students", "Switch Off" and "Deactivate" acted at once. | Fixed: switching off asks first; switching back on does not (eBooks already worked this way). |
| F8 | Mentor Sessions room | "Join Room" left the admin's sign-in token in the room's address (after `#t=`). | Fixed in `meeting-room-app/src/lib/useRoom.js`: the room reads the token, removes it from the address and keeps it for that tab only. Takes effect when the room app is next deployed. The room app could not be built here (its installed esbuild versions do not match); the file was compiled on its own and the logic run against four address forms. |

Observations, not changed:

- Digital Signage → Media returned 502 from the storage listing locally; the local storage key is the likely cause, not the page.
- Student 360 asks the At-Risk API about every student and gets a 404 for those not on the radar. The page handles it; it only shows as a failed request in the network log.
- Copy buttons (join link, display key, recap code, CDN link) could not be checked: the test browser was not in focus, which blocks the clipboard.

## Theme colours aligned with candidatePortal (22 December 2026)

The colour literals across `src` (133 files, about 4,250 values) were remapped to the candidatePortal palette (`candidatePortal/src/styles/base/tokens.css`); `src/styles/tokens.css` and the `:root` block in `app.css` carry the same values.

| Role | Before | Now |
|---|---|---|
| Brand teal / deep | `#006073` / `#004954` | `#005f73` / `#004a5a` |
| Amber | `#ffb706` | `#ffb703` |
| Text, secondary, muted, subtle | teal-tinted greys (`#16353c`, `#33525a`, `#59757b`, `#8aa0a6`) and Bootstrap greys | slate: `#1e293b`, `#334155`, `#64748b`, `#94a3b8` |
| Borders | `#d7e5e8` and similar | `#e2e8f0`, `#cbd5e1` |
| Canvas / soft panels | `#f4f7f8`, `#eef4f5` | `#f3f7fa`, `#f0f5fa`, `#f8fafc` |
| Danger | reds (`#dc2626`, `#b91c1c`) | rose: `#d1174a`, `#b0123f`, tints `#fff0f3` / `#ffe3ea` / `#ffd6df` |
| Success | greens (`#15803d`, `#155724`) | teal-green: `#146a62`, `#0d3b2f`, tint `#e3f5ea` |
| Warning | `#fff3cd`, `#856404` | `#fff1c9`, `#7a4a00` |

Not changed: fonts, radii, layout, the info blues, and about 900 one-off shades that have no counterpart in the candidatePortal palette. The portal build and unit tests pass; Orders, Home and Refunds were checked in the browser.

## Empty, failed and offline states (24 December 2026)

Every menu page (92) was opened in Chrome three times: with every read failing (offline), with every list empty, and with live data. The offline and empty conditions were simulated in the browser; writes were blocked.

| # | What | Status |
|---|---|---|
| S1 | One look for "nothing here" and "could not load": `system.css` §4 and `components/StateBlock.jsx`. Same icon tile, title, text and Retry button; a compact size for side panels, drawers and dialogs. Titles are in sentence case and the button always says Retry. | Done |
| S2 | One banner above the page while the browser is offline, and a short "back online" note. Several failed requests give one toast instead of a stack over the page header. | Done |
| S3 | Offline and network failures use one message everywhere (`lib/api.js`, `lib/apiError.js`). | Done |
| S4 | A page whose code cannot be fetched while offline says so and opens by itself on reconnect, instead of reloading into the browser's error page. | Done; not exercised in the browser |
| S5 | A failed load was shown as an empty list: Schedules (list and calendar), Residences and the students of a residence, Surveys, Roles & Permissions, User Accounts, Locations detail, Preparation Journeys, Digital Signage lists. | Fixed, with Retry |
| S6 | At-Risk Radar kept its loading skeleton for ever when its first request failed. | Fixed, with Retry |
| S7 | Leave Tracker, Tasks, Digital Signage and Leads showed 0 in the figures after a failed load. | Fixed: "—" |
| S8 | Student, lead, referrer and venue pickers read a failed search as "no match". | Fixed: a toast says the search failed; not exercised in the browser |

Not changed: Syllabus opens its built-in copy (with a notice) when the saved one cannot be loaded; Home's My Day and the Tasks board columns keep their one-line text.
