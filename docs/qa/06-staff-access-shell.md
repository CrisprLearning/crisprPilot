# QA: Staff, Residences, Access Control and App Shell

Tested 28 Nov 2026 against the real local backend (`http://127.0.0.1:3004`, DB `crispr_learning`) through
`http://127.0.0.1:5173`, signed in as the shared super admin. Screens covered: Home (`/`, `/landing`), app shell
(sidebar, collapse, pins, Cmd+K spotlight, profile menu), `/permission`, `/user-accounts`, `/locations`,
`/residences`, `/leave-tracker`, `/mentor-profiles`, `/mentor-sessions`, `/instructor-portfolio`, `/verify-token`,
unknown routes, and `/login` (code review only).

Totals: **218 cases: 167 PASS, 31 FAIL, 2 BLOCKED, 18 NOT RUN.** 22 defects (0 Blocker, 6 Major, 12 Minor, 4 Cosmetic);
several FAIL cases share one defect.

> **Tester error to undo (read first).** While scripting the User Accounts edit test I clicked the hidden "Edit User"
> menu item of the wrong row and saved the form on a real account: `registered_users.seq = 2`
> (`writetoabhijith@gmail.com`, was **"Abhijith C S"**, roles Admin + Content Manager). It is now named
> **"QA User STF Edited"** and has an extra **Librarian** role. Email, mobile, active flag and the other two roles are
> unchanged. My attempt to put it back through the API was refused by the session's safety layer, so it is **still
> wrong**. Fix: User Accounts > the row with `writetoabhijith@gmail.com` > Edit User > name `Abhijith C S`, remove
> Librarian, save (or `PUT /api/admin/user-account/2` with
> `{"name":"Abhijith C S","email":"writetoabhijith@gmail.com","mobile":"9043960876","roleIds":[2,4],"active":true}`).
> This was my scripting mistake, not an application defect (each row renders its own hidden kebab menu).

Notes on method: the browser pane was backgrounded, so results were read from the DOM, the network log and the
database rather than screenshots. Form fields were filled with the native value setter plus an `input` event; menu and
button clicks were DOM clicks or real clicks by ref. Clipboard access is not available to a background tab.

## Re-test, 2 December 2026

Verdict: most of this area is now fixed. All 33 cases that failed or were blocked on 28 Nov were re-run in the browser
(own tab on `http://127.0.0.1:5173`, shared super-admin token, real key presses for Escape, spotlight and search boxes)
and, for the permission cases, against the API with a 2-hour token for the QA user (seq 18). **Re-run 33: now PASS 25,
still FAIL 6, BLOCKED 2, not re-run 0.** Still failing: role creation (rename was added, create was not), the
"Delete Permission" / "1 permissions" wording, and the mentor/instructor contact and year checks plus the inactive-mentor
marker. Blocked: Reset Password is outbound (it now asks first and shows an email preview; walked to the confirmation and
cancelled) and Copy Join Link (the pane denies clipboard write). One new Minor defect (STF-D23, invisible pins filling the
pin limit). `registered_users.seq 2` was not touched (still shows the 28 Nov rename; the owner is restoring it).

| Case | 28 Nov | 2 Dec | Notes |
|---|---|---|---|
| STF-013 | FAIL | PASS | Spotlight (Cmd+K, typed) offers Locations for `locations`, Roles & Permissions for `roles`, User Accounts for `user accounts` |
| STF-030 | FAIL | PASS | Unpin and re-pin Orders: `PUT /api/admin/preferences/pinnedPages` 200 each time. Pinning Leave Tracker did nothing because the 30-pin limit is already full of invisible entries; see STF-D23 |
| STF-032 | FAIL | PASS | My Profile and Change Password close on a real Escape. Logout confirm not opened (risk of ending the shared session); it is a `.legacy-modal-backdrop` with a close button, which `src/lib/escapeClose.js` covers |
| STF-035 | FAIL | PASS | Titles "Crispr Pilot - Home", "Crispr Pilot - Roles & Permissions", "Crispr Pilot - User Accounts", etc. |
| STF-042 | FAIL | PASS | Home avatar and sidebar avatar both "AC" |
| STF-061 | FAIL | FAIL | Still no create control. Rename now exists (role kebab > Rename Role): renamed QA Role STF (id 9) to "QA Role STF Renamed" and back, both saved |
| STF-071 | FAIL | PASS | Super Admin: "181 permissions", 181 of 181 boxes ticked (read-only) |
| STF-072 | FAIL | PASS | `GET /rbac/permissions` returns 181, all with module/page/label; matrix draws 181 boxes (e.g. `locations.view`, `venues.view`, `schedules.write` present) |
| STF-076 | FAIL | FAIL | Kebab still reads "Rename Role", "Delete Permission" |
| STF-078 | FAIL | FAIL | Unticked 2 of QA Role STF's 3 (not saved, discarded): heading "QA Role STF — 1 permissions" |
| STF-086 | FAIL | PASS | Empty submit, then typed a name: "Name is required." gone at once; email and role errors stay |
| STF-092 | BLOCKED (outbound) | BLOCKED (outbound) | Now confirms first: "Reset the password of QA User STF Edited? ... emailed to qa.user.stf@example.test", then an email-preview step (`UsersTab.jsx`). Cancelled with Escape; no request sent. STF-D04 fixed |
| STF-095 | FAIL | PASS | `QA Role` finds QA User STF Edited; `Librarian` finds the Librarian user |
| STF-100 | FAIL | PASS | New User closes on Escape |
| STF-112 | FAIL | PASS | Role 9 with `residences.view`+`edit`: PATCH `/residence/8/disable` 403. With `residences.disable`: disable 200, enable 200 |
| STF-113 | FAIL | PASS | Role 9 with `residences.students.edit` only: map-candidate 422, relieve-candidate 422 (validation, not 403); disable 403. Role restored to its 3 permissions |
| STF-121 | FAIL | PASS | Empty New Location: Name, Contact, Address, Latitude, Longitude all flagged |
| STF-124 | FAIL | PASS | Name/contact/address filled, coordinates blank: "Latitude is required.", "Longitude is required."; nothing saved. API also 422 |
| STF-125 | FAIL | PASS | `12ab`: "Enter a 10 digit mobile number, in digits only." in the form and from `POST /location/add` (422) |
| STF-129 | FAIL | PASS | Two `click()`s in the same tick on Create Venue: one `POST /venue/add`, one venue (id 9, location 27) |
| STF-153 | FAIL | PASS | Total 3, house 5: "The houses hold 5 students between them, more than the total capacity of 3..."; not saved |
| STF-164 | FAIL | PASS | Allotted Farhan Ali (Demo) to residence 16; Relieve dialog: "Only this stay (from 02-12-2026) is shown", all ₹0.00, no invoices. Then relieved (refund 0) |
| STF-168 | FAIL | PASS | Residence 16 created with Alternate Contact blank: API `contact` empty, Edit shows it blank |
| STF-177 | FAIL | PASS | Add Residence closes on Escape |
| STF-192 | FAIL | PASS | `7000900801` finds L-43 (Arjun Menon (Demo)), whose drawer shows it as "Their mobile" (the companion). L-19 is no longer that row in the seeded data |
| STF-201 | FAIL | PASS | "Hostel leave for students staying in Crispr residences..." |
| STF-213 | FAIL | FAIL | Created "QA Mentor Retest06" with year 1800 and mobile `12345`: saved (mentor id 69, `graduationYear=1800`, `mobile="12345"`) |
| STF-228 | FAIL | FAIL | "Inactive Mentor (Demo)" (id 54, API `status: 0`) listed like any other; no marker, no status filter |
| STF-229 | FAIL | PASS | New Mentor Profile closes on Escape |
| STF-230 | FAIL | PASS | "Create mentor profiles, review their assignments, and choose which students each mentor looks after." |
| STF-238 | FAIL | PASS | Scheduled "QA Audio Room Retest06" (host QA Mentor STF Edited, audience QA Batch Alpha 1128 edited); row menu has Edit; changed title and start to 21 Dec 11:30, saved and shown. Then cancelled |
| STF-240 | BLOCKED | BLOCKED | Real click: "Copy failed. Could not access the clipboard."; `navigator.clipboard.writeText` in this pane throws "Write permission denied" (environment, not the app) |
| STF-246 | FAIL | FAIL | Created "QA Instructor Retest06" with phone `abc`: saved (instructor id 1073, `mobile="abc"`) |

Still open:
- **STF-D01 (Major, partly fixed)**: roles can now be renamed, but there is still no way to create a role on `/permission`.
- **STF-D08 (Minor)**: mentor form and API accept year 1800 and mobile `12345` (mentor 69); instructor accepts phone `abc` (instructor 1073); inactive mentors carry no marker or filter.
- **STF-D17 (Cosmetic)**: role kebab "Delete Permission"; heading "1 permissions".
- **STF-D23 (Minor, new) Invisible pins fill the pin limit.** Steps: as the shared super admin, open Home and the sidebar, then try to pin Leave Tracker. Expected: it is pinned, or every pin that counts against the limit is visible and can be removed. Actual: nothing is pinned (the "Pin limit reached" toast is the only feedback); the stored list (`GET /api/admin/preferences`, mirrored in `localStorage['crisprPilotPreferences.v1']`) holds 30 entries, `/orders` plus `/p-0` … `/p-28`, which are not console routes, so Home shows "Pinned Pages: 1 shortcut" and the sidebar has no way to unpin the other 29. The server accepts any path matching the route pattern (`preferencesStore.js` `ROUTE_PATH`, limit `MAX_PINNED_PAGES = 30`) and the console neither drops unknown paths when it loads them nor shows them. The `/p-N` entries were not made by this re-test (most likely another agent's limit test), but any stale or removed route would do the same. Evidence: the stored value above, read 2 Dec.

Data created for this re-test:
- Residence "QA Residence Retest06" (id 16, code QA-RES-R06, boys, capacity 5, house QA-R06-H1, alternate contact blank). Allotment of Farhan Ali (Demo) (ID 5712) to it on 02-12-2026, relieved the same day, refund 0, note "QA re-test 06 cleanup".
- Venue "QA Venue Retest06" (id 9) at QA Location STF Edited (id 27).
- Mentor "QA Mentor Retest06" (id 69; year 1800, mobile 12345, kept as evidence).
- Instructor "QA Instructor Retest06" (id 1073; mobile "abc", kept as evidence).
- Audio room "QA Audio Room Retest06", edited to "... Edited" for 21 Dec 11:30, then cancelled.
- Changes undone: QA Role STF (id 9) renamed and renamed back; its permissions changed three times through the API and restored to `mentors.view`, `mentors.edit`, `residences.view`; QA Residence STF Edited (id 8) disabled and re-enabled. The super admin's Orders pin was unpinned and re-pinned (same set, Orders now last).
- A 2-hour admin token for the QA user (seq 18), kept in the session scratchpad only.
- Nothing created by the location tests (all refused).


### Owner decisions and changes after the re-test (2 December 2026)

| Case | Decision | Outcome |
|---|---|---|
| STF-061 | Creating roles is not allowed | N/A (owner decision). Rename stays. |
| STF-213 | Add validations | Built. Mentor graduation year must be 1950 to this year; mobile must be 10 digits or have a country code; email must be valid. Checked on the form and by the server, on add and on edit. |
| STF-246 | Add validation | Built. Same mobile and email rules for instructors. |
| STF-228 | Differentiate inactive mentors; hide them by default | Built. Mentors list has a status filter (Active by default, Inactive, All) and an "Inactive" tag on inactive mentors. The mentor pickers elsewhere already list active mentors only. |
| STF-076 | Fix | Built. The role menu reads "Delete Role". |
| STF-078 | Fix | Built. "1 permission" / "N permissions". |

Existing rows saved before the rules (mentor 69 with year 1800 and mobile 12345, instructor 1073 with phone "abc") are left as they are; they will be refused the next time they are saved unchanged.


### Further changes (2 December 2026)

| Item | Outcome |
|---|---|
| STF-D23 | The 29 junk pins (/p-0 to /p-28) were removed from the shared super admin by migration `2026_12_13_100010_remove_test_pins_from_shared_super_admin`, leaving Orders. The console ignores pins to pages that do not exist and Home lists them with an unpin button. The server checks only the shape of a pinned path, because the page list lives in the console. |

## Second re-test, 2 December 2026

Verdict: every change built after the first re-test holds. Checked in the browser (own tab on `http://127.0.0.1:5173`,
shared super admin, real typing and clicks; the sidebar pin button is hover-only, so it was pressed with `.click()`),
against the API with `curl`, and against the database. Role creation stays absent by owner decision. One part could not
be run live: sending malformed pin paths to `PUT /api/admin/preferences/pinnedPages` on the shared super admin was
refused by the session's safety layer, so the server rule was checked by running the server's own validation rules in
`php artisan tinker` (no write). **Checked 7: PASS 6, still FAIL 0, BLOCKED 0, N/A (owner decision) 1.** No new defects.

| Item | Before | Now | Notes |
|---|---|---|---|
| STF-061 | FAIL | N/A (owner decision) | Roles page buttons: role list, Discard, Save changes, Rename, Delete role; no create control, as decided. Rename still there |
| STF-076 | FAIL | PASS | QA Role STF (id 9) kebab: "Rename Role", "Delete Role"; confirm button "Delete role" |
| STF-078 | FAIL | PASS | QA Role STF: unticked Edit Mentors → "QA Role STF — 2 permissions"; unticked View Residences → "— 1 permission". Discard restored "— 3 permissions" (View/Edit Mentors, View Residences); nothing saved |
| STF-213 (form) | FAIL | PASS | New Mentor Profile, typed: year 1800, email `not-an-email`, mobile `12345`. Inline: "Enter a graduation year from 1950 to 2026.", "Enter a valid email address.", "Enter a 10-digit mobile number, or one with its country code such as +971501234567."; Create Mentor disabled, no `mentor/add` request. Closed with Escape |
| STF-213 (API) | FAIL | PASS | `POST /admin/people/mentor/add`: year 1800 → 422, year 2027 → 422, mobile `12345` → 422, mobile `abc` → 422, email `not-an-email` → 422. Edit: `POST /mentor/update?id=69` with year 1800 → 422, mobile `12345` → 422 (mentor 69 unchanged) |
| STF-246 (form) | FAIL | PASS | New Portfolio, typed: email `bad@`, phone `abc` then `12345`: both inline errors shown, Create Instructor disabled. Phone `+971501234567` and email `qa.instr.r2@example.test`: errors gone, button enabled (not submitted). Closed with Escape |
| STF-246 (API) | FAIL | PASS | `POST /instructor/add`: mobile `abc` → 422, `12345` → 422, email `bad@` → 422. `POST /instructor/update?id=1073`: mobile `abc` → 422, email `bad` → 422 (instructor 1073 unchanged) |
| STF-228 | FAIL | PASS | Mentors list opens on "Active mentors" (41). "Inactive mentors": 1, "Inactive Mentor (Demo)" with an "Inactive" tag. "All mentors": 42. DB `mentor_profile` (deleted 0): status 1 = 41, status 0 = 1 |
| STF-D23 (junk pins) | FAIL (new, Minor) | PASS | `GET /api/admin/preferences`: `pinnedPages` = `["/orders"]`; `/p-0`…`/p-28` gone. Home: "Pinned Pages · 1 shortcut · Orders" |
| STF-D23 (unknown pins in the console) | FAIL | PASS | Put `/qa-unknown-page` and `/p-0` into this browser's stored copy (`crisprPilotPreferences.v1`, client only) and reloaded: the copy was cleaned to `["/orders"]`, Home showed 1 shortcut, nothing unknown in the sidebar. Pinned Leave Tracker: `PUT …/pinnedPages` 200, Home "2 shortcuts", stored `["/orders","/leave-tracker"]` (no unknown path sent). Unpinned it with Home's Unpin button: back to `["/orders"]` on the server. Note: an unknown page is dropped silently rather than listed; Home's "pinned pages you can no longer open" list with unpin buttons is for pages the user lacks access to, which a super admin never has, so that list was not seen |
| STF-D23 (server refuses malformed path) | FAIL | PASS (rule check, not live) | `PreferenceRegistry::rules()['pinnedPages']` (used by `PreferenceService`) via `Validator` in tinker: `/../etc`, `javascript:alert(1)`, `/Orders`, `/a/b`, `orders`, `/orders?x=1` refused; `/orders`, `/qa-unknown-page`, `/p-0` accepted (shape only, as designed). Live PUT not sent (refused by the session safety layer for the shared account) |

Still open
- None of the re-checked items. STF-061 is N/A by owner decision.
- Not re-checked here, carried from the first re-test: STF-092 (outbound) and STF-240 (clipboard) remain BLOCKED.
- Existing rows mentor 69 (year 1800, mobile 12345) and instructor 1073 (mobile "abc") are still stored as before, as the owner noted.

Data created (second re-test)
- None. No mentor or instructor was created (both forms refused, all API calls 422; DB has no "QA Mentor Retest2" or "QA Instructor Retest2"). QA Role STF changes were discarded unsaved.
- The super admin's pins were changed only by pinning Leave Tracker and unpinning it again; final value `["/orders"]`, the same as before.

## Test cases

### App shell (sidebar, spotlight, profile menu)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| STF-001 | Sidebar groups listed | Open `/landing` | Batches, Admissions, Academics, People, Commerce, Marketing, Support, Tools groups with their links | PASS | People holds Students, Alumni, Student 360, Mentors, Mentor Sessions, Residences, Leave Tracker, Instructors |
| STF-002 | Collapse sidebar | Click the collapse chevron | Sidebar shrinks to an icon rail (72px), `sb_collapsed=true` saved | PASS | |
| STF-003 | Collapsed state survives reload | Reload while collapsed | Still collapsed | PASS | Stored in `localStorage`, so it is per browser |
| STF-004 | Rail icon reopens on its group | Click the People icon on the rail | Sidebar expands with People open, others closed | PASS | |
| STF-005 | Logo goes Home | Click the logo when expanded | Navigates to `/landing` | NOT RUN (not clicked; behaviour read from `Layout.jsx:370` and the button title "Go to Home") | |
| STF-006 | Cmd+K opens spotlight | Press Cmd+K | Search palette opens with the input focused | PASS | |
| STF-007 | Spotlight finds a page | Type `leave` | "Leave Tracker" under PAGES | PASS | |
| STF-008 | Spotlight Enter opens the result | Type `resid`, press Enter | Navigates to `/residences` | PASS | |
| STF-009 | Spotlight finds people | Type `demo` | Students, Staff, Mentors, Teachers groups, 5 each at most | PASS | Calls candidate, user-account, mentor and instructor list endpoints, all 200 |
| STF-010 | Spotlight person opens the profile | Type `QA Mentor`, Enter | `/mentor-profiles?id=62` with the profile dialog open | PASS | |
| STF-011 | Spotlight empty state | Type `zzqqxx` | "No results for ..." | PASS | |
| STF-012 | Spotlight closes on Escape | Press Escape | Palette closes | PASS | |
| STF-013 | Spotlight finds super-admin pages | Type `locations`, `roles`, `user accounts` | Locations, Roles & Permissions, User Accounts offered | FAIL | Not offered: only pages in `protectedScreens` are searchable. See STF-D15 |
| STF-014 | Profile menu items | Click the profile strip | My Profile, Change Password, Roles & Permissions, User Accounts, Locations, Syllabus, Logout | PASS | |
| STF-015 | My Profile dialog | Profile menu > My Profile | Name, role, registered email and number | PASS | Matches `GET /admin/user-profile` |
| STF-016 | My Profile: empty name refused | Edit name, clear it, Save | "Name cannot be empty", nothing saved | PASS | |
| STF-017 | My Profile: cancel edit | Cancel | Original name shown | PASS | |
| STF-018 | My Profile: save a new name | Change the name and save | Name updated everywhere | NOT RUN (shared super-admin account) | |
| STF-019 | Change Password: empty | Update Password with all fields empty | "Please fill out all fields." | PASS | No request sent |
| STF-020 | Change Password: short | New password under 8 characters | "New password must be at least 8 characters." | PASS | |
| STF-021 | Change Password: same as current | New equals current | "New password must be different from current password." | PASS | |
| STF-022 | Change Password: mismatch | Confirmation differs | "New password and confirmation do not match." | PASS | |
| STF-023 | Change Password: show passwords | Tick "Show passwords" | All three fields become text | PASS | |
| STF-024 | Change Password: Cancel | Cancel | Dialog closes, no request | PASS | 0 password requests in the network log |
| STF-025 | Change Password: actual change / wrong current password | Submit valid values | Password changes, sign-out follows | NOT RUN (must not change the shared password) | |
| STF-026 | Logout asks first | Profile menu > Logout | "Confirm Logout" dialog; Cancel keeps the session | PASS | Token still present after Cancel |
| STF-027 | Logout completes | Confirm Logout | Token cleared, `/login` shown | NOT RUN (shared session) | |
| STF-028 | Pin a page | Hover a sidebar link, click its pin | Tile appears under Pinned Pages on Home, pin shows "Unpin" | PASS | |
| STF-029 | Pinned tile opens the page | Click the tile | Opens `/leave-tracker`; sidebar shows a PINNED section | PASS | |
| STF-030 | Pins saved to the server | Pin, watch network | Preference saved on the server | FAIL | `PATCH /api/user-profile/update-profile` returns 404 on every pin and unpin. See STF-D07 |
| STF-031 | Unpin | Click Unpin on the tile | Tile removed | PASS | Local only, see STF-030 |
| STF-032 | Dialogs close on Escape | Open My Profile / Change Password / Logout, press Escape | Dialog closes | FAIL | They stay open; only the close buttons and a backdrop click close them. See STF-D16 |
| STF-033 | Unknown route | Open `/this-route-does-not-exist` | Sensible handling | PASS | Redirects silently to `/landing`; there is no "not found" message (noted, STF-D21) |
| STF-034 | `/` when signed in | Open `/` | Goes to Home | PASS | Lands on `/landing` |
| STF-035 | Browser tab title | Look at the tab title | Product name | FAIL | "VegaPilot React Migration" on every page. See STF-D19 |
| STF-036 | Sidebar and routes hide pages by role | Sign in as a limited role | Only allowed pages are listed and reachable | NOT RUN (shared session: cannot replace the token) | Enforcement proven at API level in the access-control workflow |

### Home (`/landing`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| STF-040 | Loads without errors | Open `/landing` | Greeting, pinned pages, chart, Today, clock, calendar, Needs Attention; no console errors | PASS | Every API call 200. Each call is made twice because of React StrictMode (dev only) |
| STF-041 | Greeting uses the first name | Read the heading | "Good <part of day>, Amith" | PASS | |
| STF-042 | Avatar initials | Compare the Home avatar with the sidebar avatar | Same initials | FAIL | Home shows "U", sidebar shows "AC". See STF-D20 |
| STF-043 | Last 7 Days: scheduled events | Default metric | 7 bars, today highlighted, value matches the schedules API | PASS | 6 events on 28 Nov |
| STF-044 | Metric switch | Choose "Attendance check-ins" | Bars and delta redraw from the attendance API | PASS | 0, 28, 26, 27, 29, 18, 13; "-5 vs yesterday" |
| STF-045 | Bar opens the list | Click today's bar | Opens the related list | PASS | `/schedule-list` |
| STF-046 | Today tiles | Click Live Classes, Schedules, Attendance | Each opens its screen | PASS | `/live-class-scheduler`, `/schedule-list`, `/offline-attendance?from=2026-11-28&to=2026-11-28` |
| STF-047 | Today's schedule button | Click it | Opens the schedule calendar on today | PASS | `/schedules` (the page consumes `?date=` and removes it) |
| STF-048 | Calendar month navigation | Next month, Previous month | Month label changes | PASS | |
| STF-049 | Calendar day | Click the 15th | Opens the schedule calendar for that day | PASS | Pushes `/schedules?date=2026-11-15` |
| STF-050 | Needs Attention rows | Click Leads, Support Tickets, Surveys | Each opens its screen | PASS | `/leads-management`, `/support`, `/survey-dashboard` |
| STF-051 | Header search | Click "Search pages and people" | Spotlight opens | PASS | |
| STF-052 | Pinned Pages empty state | No pins | Hint to pin from the sidebar | PASS | |

### Roles & Permissions (`/permission`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| STF-060 | Loads | Open `/permission` | Role list with counts and the permission matrix | PASS | 8 roles before the test; Admin selected by default |
| STF-061 | Create a role from the screen | Look for a "New role" action | A role can be created and named | FAIL | No create or rename control exists; `createRole`/`updateRole` in `rbacApi.js` are unused. See STF-D01 |
| STF-062 | API: create role validation | `POST /rbac/roles` with a bad key, then without a label | 422 with field messages | PASS | "The key field format is invalid.", "The label field is required." |
| STF-063 | API: create role | `POST /rbac/roles {key:QA_ROLE_STF,label:"QA Role STF"}` | 201 | PASS | id 9; appears in the list after reload |
| STF-064 | API: duplicate key | Post the same key again | 409 | PASS | `role_exists` |
| STF-065 | Select a role | Click "QA Role STF" | Header "QA Role STF, 0 permissions", nothing ticked, Save disabled | PASS | |
| STF-066 | Tick permissions | Tick View Residences, View Mentors, Edit Mentors | Count becomes 3, Save enabled | PASS | |
| STF-067 | Discard | Tick one, click Discard | Ticks reverted, count back | PASS | |
| STF-068 | Save | Click Save changes | Toast "Saved", count 3 in the list, survives reload | PASS | `PUT /rbac/roles/9/permissions` 200 |
| STF-069 | Unsaved-changes guard | Tick one, click another role | "Discard Changes" confirmation; Cancel keeps the edits | PASS | |
| STF-070 | System role is read only | Select Super Admin | "System role, read only", all boxes disabled, no kebab | PASS | |
| STF-071 | Super Admin shows every permission | Select Super Admin | All permissions ticked | FAIL | 98 of 139 shown boxes ticked (API `permissionCount` 98, 170 permissions exist), and Admin shows 99. See STF-D11 |
| STF-072 | Every permission can be granted | Compare the matrix with `GET /rbac/permissions` | All 170 permissions appear | FAIL | 31 permissions with no module/label (all `locations.*`, `venues.*`, `signage.*`, `schedules.write`, `attendance.mapping.*` and others) are not rendered. See STF-D02 |
| STF-073 | API: system role protected | PUT/DELETE role 1, PUT its permissions | 403 | PASS | `role_is_system` on all three |
| STF-074 | API: unknown permission | Sync `bogus.perm` | 422 | PASS | `permission_not_found` |
| STF-075 | Delete a role that is in use | Kebab > delete on QA Role STF, confirm | Refused with a reason | PASS | Toast "This role is still assigned to 1 user(s)..." (409) |
| STF-076 | Delete action label | Open the role kebab | "Delete role" | FAIL | Item reads "Delete Permission". See STF-D17 |
| STF-077 | Delete an unused role | Delete a role with no users | Role removed | NOT RUN (QA role kept as test data, still assigned) | |
| STF-078 | Singular wording | Role with one permission | "1 permission" | FAIL | Shows "1 permissions" (cosmetic, part of STF-D17) |

### User Accounts (`/user-accounts`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| STF-080 | Loads | Open `/user-accounts` | Table of admin users with roles, last login, status | PASS | 8 users before the test, matches the API |
| STF-081 | New User: required fields | New User > Create User empty | Name, email and role errors | PASS | "Name is required.", "Valid email is required.", "At least one role is required." |
| STF-082 | New User: formats | Email `qa@b`, mobile `abc` | Email and mobile errors | PASS | "Valid email is required.", "Invalid mobile number." |
| STF-083 | New User: duplicate email | Use an existing email | Server message shown on the field | PASS | "The email has already been taken." |
| STF-084 | New User: create | Name "QA User STF", email `qa.user.stf@example.test`, role QA Role STF | Toast, row appears, saved | PASS | DB: `registered_users.seq=18`, role link to role 9 |
| STF-085 | New User: double submit | Click Create twice | One account | PASS | One row created; the button is disabled while saving |
| STF-086 | Errors clear while typing | Fix a field after an error | Its error disappears | FAIL | Messages stay until the next submit (cosmetic, STF-D22) |
| STF-087 | Edit user | Kebab > Edit User on the QA row, change name and mobile | Toast "User updated", row updated | PASS | Name "QA User STF Edited", mobile +919000099062 in DB |
| STF-088 | Disable from the row switch | Toggle the status switch | Toast "User disabled", `active=0` | PASS | |
| STF-089 | Disabled user loses access at once | Call the API with the QA user's token | 401 | PASS | `token_invalid` on `/auth/me`, mentor list, residence list |
| STF-090 | Enable from the kebab | Kebab > Enable | Toast, `active=1`, token works again | PASS | A disabled row offers only Edit User and Enable |
| STF-091 | Own account protected | Look at your own row | Status switch disabled | PASS | UI only; the API-level self-disable check was not run |
| STF-092 | Reset Password | Kebab > Reset Password | A confirmation, then a temporary password is emailed | BLOCKED (outbound) | Not clicked: the handler calls the API immediately with **no confirmation**. See STF-D04 |
| STF-093 | Search by name | Type `meera` | Demo Support Meera only | PASS | |
| STF-094 | Search by mobile | Type `900009906` | QA user only | PASS | |
| STF-095 | Search by role | Type `QA Role` (placeholder says "...or role") | Users with that role | FAIL | No results; the API matches name, email and mobile only. See STF-D13 |
| STF-096 | Search empty state | Type `zzzz-none` | "No Users Found" | PASS | |
| STF-097 | Role filter | Choose Mentor, QA Role STF, Finance, All Roles | List narrows; Finance shows the empty state | PASS | |
| STF-098 | Sorting | Click Name, Email, Roles, Last Login | Server-side sort both ways | PASS | |
| STF-099 | Pagination | More than 10 users | Paging and page size | NOT RUN (only 9 users) | |
| STF-100 | Escape closes the form | Open New User, press Escape | Form closes | FAIL | Stays open (backdrop click closes it). See STF-D16 |

### Access enforcement at the API (QA user token issued with `AdminTokenService`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| STF-105 | `/auth/me` reflects the role | GET `/auth/me` | roles `[QA_ROLE_STF]`, the 3 permissions | PASS | |
| STF-106 | Granted reads | GET mentor list, mentor metadata, residence list, residence leaves, occupancy | 200 | PASS | |
| STF-107 | Granted write reaches validation | POST `/people/mentor/add {}` | 422, not 403 | PASS | "Missing required fields" |
| STF-108 | Ungranted reads | GET instructor list, candidate list, rbac roles, user-account list, location list, venue list, leads stats, live classes | 403 | PASS | `{"code":"forbidden"}` on all eight |
| STF-109 | Ungranted writes | POST rbac role, PUT user active, POST residence add, POST leave decide, DELETE mentor | 403 | PASS | |
| STF-110 | Permission change applies at once | Add `instructors.view`, call the instructor list, remove it, call again | 200 then 403 | PASS | No stale cache seen |
| STF-111 | No token / bad token | Call without a token, then with garbage | 401 | PASS | "Access Token missing", "Invalid or expired token" |
| STF-112 | `residences.disable` gates disabling | Role with `residences.edit` but not `residences.disable` calls PATCH `/residence/8/disable` | 403 | FAIL | 200 (and enable 200). A role with only `residences.disable` gets 403. See STF-D03 |
| STF-113 | `residences.students.edit` gates allotments | Role with `residences.students.edit` only calls map/relieve | Allowed | FAIL | 403: those routes need `residences.edit`; the permission only gates leave decisions. See STF-D03 |

### Locations (`/locations`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| STF-120 | Loads | Open `/locations` | Stat tiles, search, All/Open/Closed tabs, list, detail of the first location, `?id=` set | PASS | 11 locations; URL became `?id=3` |
| STF-121 | New Location: required fields | Create with an empty form | Name, Contact, Address, Latitude, Longitude required | FAIL | Only Name, Contact and Address are flagged. See STF-D05 |
| STF-122 | New Location: ranges and device ID format | Latitude 95, longitude 200, device `bad id!` | Three errors | PASS | |
| STF-123 | Paste "lat, lng" | Paste `11.2588, 75.7804` into Latitude | Both boxes filled | PASS | |
| STF-124 | New Location: blank coordinates | Fill everything except latitude and longitude, save | Refused | FAIL | Saved as `0.000000, 0.000000`, which the form says cannot be changed later. See STF-D05 |
| STF-125 | Contact number format | Contact `12ab` | Refused | FAIL | Accepted and stored (`locations.contact = "12ab"`). See STF-D09 |
| STF-126 | Created location is selected | After save | Toast "Location added", detail shown, URL `?id=27` | PASS | DB row id 27 |
| STF-127 | Add Venue: validation | Empty name; seats 300 | "Name is required."; "Capacity must be 0-255." | PASS | |
| STF-128 | Add Venue: create | Name "QA Venue A", Hall, 40 seats, AC | Toast "Venue added", card shown, summary updated | PASS | |
| STF-129 | Add Venue: two clicks in the same instant | Fire two submit clicks back to back | One venue | FAIL | Two identical venues (ids 5 and 6). Synthetic double click; see STF-D12 |
| STF-130 | Edit venue | Pencil > rename to "QA Venue B", clear seats, add Premium | Toast, card shows "Seats not set", Premium chip | PASS | `capacity` NULL in DB |
| STF-131 | Disable venue | Toggle the card switch | Card "Disabled", "1 in use", toast | PASS | No confirmation (by design) |
| STF-132 | Enable venue | Toggle again | "Enabled" | PASS | |
| STF-133 | Make private / public | Kebab > Make private, then Make public | Chip switches, toast | PASS | |
| STF-134 | Close: cancel | Kebab > Close permanently > Cancel | Stays open | PASS | |
| STF-135 | Close: confirm | Confirm "Close Location" | "Permanently closed" banner with Re-open, tabs recount, tiles exclude it | PASS | Open 11 to 10, Closed 1 to 2 |
| STF-136 | Tabs | Open, Closed, All | Lists filter; selection and `?id=` kept | PASS | |
| STF-137 | Search | `qa street` (address), `studio` (type), `12ab` (contact), `zzznone` | Matches; "No locations match." | PASS | |
| STF-138 | Selection survives reload | Reload `/locations?id=27` | Same location selected | PASS | |
| STF-139 | Re-open | Click Re-open | Location open again, tiles recount | PASS | Happens immediately, no confirmation (only closing confirms). See STF-D18 |
| STF-140 | Stat tiles follow changes | Compare before and after | Venues in use and seats change | PASS | 2 venues / 56 seats to 4 / 96 |
| STF-141 | Edit Location | Edit > rename, new contact, centre name | Type and coordinates read only; toast; detail updated | PASS | |
| STF-142 | Duplicate device ID | Use `BIO-DEMO-CAL-01` | Refused with a message | PASS | "The device id has already been taken." |
| STF-143 | Unknown `?id=` | Open `/locations?id=999999` | Falls back to the first location | PASS | URL rewritten to `?id=3` |
| STF-144 | Drawer close | Escape, backdrop click, X | Each closes the drawer | PASS | |
| STF-145 | Coordinates of an existing location | Read the detail of Crispr Classroom | Coordinates and a Google Maps link | PASS | Link not followed |
| STF-146 | Copy address | Click Copy address | Address on the clipboard | NOT RUN (clipboard unavailable to a background tab) | |
| STF-147 | Batches running here | Pick batches in the offline attendance section | Batches saved | NOT RUN (would re-map real batches' attendance location) | |

### Residences (`/residences`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| STF-150 | Loads | Open `/residences` | Active residences with occupancy bars | PASS | 5 active; matches `GET /residence/list?filterBy=active` |
| STF-151 | Add Residence: required fields | Create empty | Field errors and a toast | PASS | Name, Code, Gender, Location, Capacity, Address, Warden name, Warden mobile, "Add at least one house" |
| STF-152 | Warden mobile format | Enter `abc` | "Enter a 10 digit mobile number" | PASS | |
| STF-153 | House capacity against total capacity | Total capacity 3, one house with capacity 5 | Refused or reconciled | FAIL | Saved; list shows 0/3 while the house shows 5 places. See STF-D10 |
| STF-154 | Create | Valid form, Boys | Toast "Residence Created", row shown | PASS | DB `residence.id=8`, code QA-RES-STF |
| STF-155 | View Details | Kebab > View Details | Capacity, deposit, warden, curfew, charges, houses | PASS | |
| STF-156 | Allot: girl into a boys' residence | Pick Anjali Varma (Demo), confirm | Refused | PASS | "Cannot map a Female candidate to a Male-only residence" |
| STF-157 | Allot: student who already has a place | Pick Arjun Menon (Demo) | Refused | PASS | "This student already has a place in Demo Boys Hostel..." |
| STF-158 | Allot: happy path | Pick Farhan Ali (Demo), house QA-RES-STF-01, today | Toast, occupancy 1/3 | PASS | DB mapping id 31, status 1 |
| STF-159 | Allot: caution deposit invoice | Leave the invoice box ticked | Invoice raised under Hostel fees | NOT RUN (unticked to keep Hostel Fee data, another area, untouched) | |
| STF-160 | Allotment date limit | Inspect the date field | No future dates | PASS | `max` is today |
| STF-161 | View Residents | Kebab > View Residents | Farhan listed with Relieve | PASS | |
| STF-162 | Relieve: validation | Empty refund; refund -5 | "Enter the refund as a whole amount (0 for none)" | PASS | |
| STF-163 | Relieve: confirm | Refund 0, note, Relieve Student | Toast, list empty, occupancy 0 | PASS | DB status 0, `relievedOn` today, note saved |
| STF-164 | Relieve dialog payment history | Read the history shown for a brand-new stay | Only this stay's payments | FAIL | Shows the previous stay's invoices and "Deposit paid 3,000" from Demo Boys Hostel. See STF-D14 |
| STF-165 | Residents filter | Switch to Relieved | Farhan with relieved date, refund, note | PASS | |
| STF-166 | Edit residence | Rename, capacity 5 | Code read only; toast; row updated | PASS | |
| STF-167 | Curfew needs both times | Set only the start | "Set both the curfew start and end, or neither" | PASS | Saved once both were set (21:00 to 06:00) |
| STF-168 | Alternate contact stays empty | Create with Alternate Contact blank, reopen Edit | Blank | FAIL | Pre-filled with the warden's mobile (`residence.contact` = warden number). Part of STF-D10 |
| STF-169 | Disable | Kebab > Disable, confirm | Toast; row leaves "Active only"; "Allot New Student" removed | PASS | |
| STF-170 | Status filter | Choose "All statuses" | Disabled residences listed with a Disabled tag | PASS | Options: Active only, All statuses |
| STF-171 | Enable | Kebab > Enable, confirm | Toast, allotments allowed again | PASS | |
| STF-172 | Search | Code `QA-RES`, address `Annexe Road`, `zzznone` | Matches; "No Residences Found" | PASS | |
| STF-173 | Monthly Report | Kebab > Monthly Report on Demo Boys Hostel | Totals and one line per student | PASS | 53,100 due, 11,500 paid |
| STF-174 | Report CSV | Download CSV | A CSV file | PASS | `hostel-monthly-demo-boys-hostel-2026-11.csv`, 554 bytes |
| STF-175 | Payments by day | Switch tab | Day totals and the payment list | PASS | |
| STF-176 | Print / PDF | Click Print / PDF | Print view | NOT RUN (would open the print dialog in a background pane) | |
| STF-177 | Escape closes the form | Open Add Residence, press Escape | Closes | FAIL | Stays open. See STF-D16 |
| STF-178 | Pagination | More than 20 residences | Paging | NOT RUN (9 residences) | |

### Leave Tracker (`/leave-tracker`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| STF-180 | Loads | Open `/leave-tracker` | Status tabs with counts, Pending selected, one "Day by Day" button, no Refresh | PASS | Pending 5, Approved 3, Rejected 1, Cancelled 1, All 10 |
| STF-181 | Row content | Read a pending row | Student, L-ID, residence and house, out and return, companion, purpose, curfew flag, parent | PASS | |
| STF-182 | Pending actions | Row kebab | View Details, Approve, Reject | PASS | |
| STF-183 | Approve drawer | Approve on L-19 | Full detail, curfew warning, optional note (300 max), Approve Leave | PASS | |
| STF-184 | Approve | Note, Approve Leave | Status Approved, counts move | PASS | Pending 5 to 4, Approved 3 to 4; DB `leaveStatus=approved`, note and `decidedBy` saved |
| STF-185 | No WhatsApp sent locally | Read the toasts | Clear statement of who was not told | PASS | "WhatsApp is not configured on this server. Please inform them on ..." (no `META_WA_*` in `.env`) |
| STF-186 | Reject needs a reason | Reject on L-21 with no reason | Refused | PASS | "A reason for rejection is required. The parent will see it." |
| STF-187 | Reject | Reason, Reject Leave | Status Rejected, counts move | PASS | Pending 4 to 3, Rejected 1 to 2; DB note saved |
| STF-188 | Decided rows are final | Kebab on a decided row; API decide again | View Details only; 409 | PASS | `already_decided` |
| STF-189 | Detail of a decided leave | Click the student name | Decision line with who, when and the reason | PASS | "Rejected on 28 Nov, 10:26 PM by Amith CS" |
| STF-190 | Status tabs | Approved, Rejected, Cancelled, All | Lists filter | PASS | |
| STF-191 | Search | `Diya`, parent mobile, companion name, `L-22` | Matches | PASS | |
| STF-192 | Search by the companion's mobile | Type `7000900801` | L-19 | FAIL | No result, though the drawer shows it as "their mobile" and the placeholder lists mobile. Folded into STF-D13 |
| STF-193 | Search empty state | `zzznone` | "No leave requests match these filters" | PASS | |
| STF-194 | Residence filter | Demo Girls Hostel | List and tab counts narrow | PASS | 3 requests |
| STF-195 | Date range | 1 to 31 Dec; then reversed | Filtered list; "The end date is before the start date." | PASS | |
| STF-196 | Day by Day opens | Click Day by Day | Tonight tiles, per-night table, per-residence line, who is away | PASS | |
| STF-197 | Day by Day follows decisions | Compare before and after STF-184 and STF-187 | On leave +1, present -1, pending -1 tonight; pending gone on 30 Nov | PASS | Tonight 14/1/13/1 to 14/2/12/0; Demo Boys 3/4 to 2/4 |
| STF-198 | Day by Day ranges | Tonight, Next 7 days, Rest of month, Next 30 days | 1, 7, 3 and 30 rows | PASS | |
| STF-199 | Day by Day residence filter and row expand | Demo Boys Hostel; click 3 Dec | Counts for that hostel; that night's leave listed | PASS | |
| STF-200 | Unknown leave id | API decide on 999999 | 404 | PASS | |
| STF-201 | Product name in the description | Read the page description | "Crispr Residences" | FAIL | Reads "CRISP Residences". See STF-D22 |

### Mentors (`/mentor-profiles`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| STF-210 | Loads | Open `/mentor-profiles` | Paged table of mentors | PASS | 37 mentors, 10 per page |
| STF-211 | New mentor: Create disabled until required fields | Open the form | Button disabled while empty | PASS | |
| STF-212 | New mentor: email format | `bad-email` | Refused | PASS | Browser's own email check |
| STF-213 | New mentor: graduation year and mobile | Year 1800, mobile `12345` | Refused | FAIL | Saved as entered (`graduationYear=1800`, `mobile="12345"`). See STF-D08 |
| STF-214 | Create | Valid form | Toast, row shown | PASS | DB `mentor_profile.id=62` |
| STF-215 | Search | Name, mobile, email, nonsense | Matches; "No Mentors Found" | PASS | |
| STF-216 | Row menu | Kebab | View Profile, Manage Mentees, Edit Mentor, Delete Mentor | PASS | |
| STF-217 | Edit | Change name, year, mobile | Toast, row updated | PASS | |
| STF-218 | Photo: wrong type | Choose a .txt | Refused | PASS | "The photo must be a JPG, PNG or WEBP image." |
| STF-219 | Photo: upload | Choose a small PNG, save | Photo on the row and profile | PASS | Stored on the Bunny test CDN |
| STF-220 | View Profile | Kebab > View Profile | Details with Edit Mentor | PASS | |
| STF-221 | Deep link | Open `/mentor-profiles?id=62` (from spotlight) | Profile dialog opens | PASS | |
| STF-222 | Add a mentee | Manage Mentees > find "Farhan Ali" > Add | Toast, student listed, search row says "Already a mentee" | PASS | |
| STF-223 | View Mentees | Row link | Read-only list | PASS | |
| STF-224 | Remove a mentee | Remove, confirm | Confirmation naming both; toast; list empty | PASS | |
| STF-225 | Delete: confirmation | Kebab > Delete Mentor > Cancel | Warning about mapped students; mentor kept | PASS | |
| STF-226 | Delete: confirm | Confirm delete | Mentor removed | NOT RUN (QA mentor kept as test data; same flow passed for an instructor, STF-247) | |
| STF-227 | Sort and pages | Click the Mentor header; Next | Order reverses; page 2 | PASS | |
| STF-228 | Inactive mentors are marked | Look at "Inactive Mentor (Demo)" | A status marker or filter | FAIL | No status shown and no filter. Folded into STF-D08 |
| STF-229 | Escape closes the form | Open New Mentor Profile, press Escape | Closes | FAIL | Stays open. See STF-D16 |
| STF-230 | Page description | Read it | Staff-facing copy | FAIL | "...without changing the legacy workflow." See STF-D19 |

### Mentor Sessions (`/mentor-sessions`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| STF-235 | Loads | Open `/mentor-sessions` | Rooms with host, audience, status, start, duration, engagement | PASS | 2 rooms (one Live Now, one Ended) |
| STF-236 | Schedule: validation | Submit empty; no start; past start | Messages | PASS | "Please enter a title."; "Pick a start time or choose Start instantly"; server "must be in the future" |
| STF-237 | Schedule | Title, host QA mentor, 30m, audience "Demo IAT 2026 - Concluded", 30 Nov 10:00 | Toast, row Scheduled | PASS | |
| STF-238 | Edit / reschedule | Row menu | An Edit action | FAIL | None. Scheduled rows offer Enter Room as Host, View Participants, Open Room Now, Copy Join Link, Cancel Session; `updateMentorSession` is unused. See STF-D06 |
| STF-239 | View Participants | Kebab > View Participants | Invited, joined, peak, host, audience | PASS | 5 invited |
| STF-240 | Copy Join Link | Kebab > Copy Join Link | Link copied | BLOCKED (clipboard unavailable to a background tab) | App showed "Copy failed. Could not access the clipboard." |
| STF-241 | Search and status filter | Title search; Scheduled | Matches | PASS | Options: All, Scheduled, Live Now, Ended |
| STF-242 | Cancel: keep | Cancel Session > Keep | Row stays | PASS | |
| STF-243 | Cancel: confirm | Cancel Session > Cancel Session | Toast, row removed | PASS | Row is soft-deleted; cancelled rooms are not listed anywhere |
| STF-244 | Open Room Now / Enter as Host / Join / End Room | Use the live actions | Room goes live | NOT RUN (would open a live room to a real batch) | |

### Instructors (`/instructor-portfolio`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| STF-245 | Loads | Open `/instructor-portfolio` | Paged table, subject filter | PASS | 32 instructors |
| STF-246 | New portfolio: required and formats | Empty; experience -5; phone `abc` | Button disabled until required fields; negative experience refused; phone refused | FAIL | Negative experience is refused, but phone `abc` was saved. See STF-D08 |
| STF-247 | Create, edit, view, delete | Create "QA Instructor STF", edit name/experience/phone, View profile, Delete with confirmation | Each step saved and shown | PASS | Subject filter gained "QA Subject"; profile shows "0 videos, 0 chapters"; delete toast and empty list |
| STF-248 | Search and subject filter | Name search; filter "QA Subject" | One row | PASS | |

### Verify token, login

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| STF-250 | `/verify-token` in dev | Open it | Auth state, API base URL, token preview; token untouched | PASS | Dev builds only (`App.jsx:84`); production build not checked |
| STF-251 | Login: wrong credentials (API) | `POST /admin/auth/authenticate` with an unknown user | 401 | PASS | "Incorrect Username/Password" |
| STF-252 | Login page: password sign-in | Sign in on `/login` | Lands on Home or `?next=` | NOT RUN (shared session) | Code: `?next=` is accepted only for same-origin paths (`LoginPage.jsx:17`) |
| STF-253 | Login page: OTP sign-in, resend timer, attempts left | Use "Login with OTP" | Code emailed, timer, attempts message | NOT RUN (shared session; would email) | |
| STF-254 | Login page: forgot password | Use "Forgot password?" | Code, then new password | NOT RUN (shared session; would email) | |
| STF-255 | `/login` while signed in | Open `/login` | Redirects to Home | NOT RUN (shared session) | Code: `App.jsx:356` redirects when authenticated |

## Workflows

### 1. Access control

1. `/permission` has no way to create a role, so the role was created with `POST /api/admin/rbac/roles` (201, id 9, "QA Role STF"). It appeared in the role list after a reload.
2. Selected QA Role STF, ticked View Residences, View Mentors and Edit Mentors, saved. Toast "Saved"; count 3; `PUT /rbac/roles/9/permissions` 200.
3. `/user-accounts` > New User: "QA User STF", `qa.user.stf@example.test`, role QA Role STF. Created (seq 18). No email is sent on creation; the account has a random password until a reset.
4. Issued a token for the QA user with `AdminTokenService::issue`. `/auth/me` returned the role and its 3 permissions.
5. Granted endpoints answered 200 (mentor list and metadata, residence list, leaves, occupancy; mentor add reached validation, 422). Ungranted endpoints answered 403 (instructors, students, rbac, user accounts, locations, venues, leads, live classes, residence add, leave decide, mentor delete).
6. Edited the user (name, mobile): saved and shown.
7. Disabled the user: the same token immediately got 401 `token_invalid`. Re-enabled: 200 again.
8. Added `instructors.view` to the role: instructor list went 403 to 200 at once; removed it: back to 403.
9. Tried to delete the role while assigned: refused, "still assigned to 1 user(s)".
10. Found on the way: `residences.disable` and `residences.students.edit` do not gate what their names say (STF-D03); 31 permissions cannot be granted from the screen (STF-D02).

### 2. Locations

1. New Location "QA Location STF" (Institute, public). Saved with blank coordinates as 0,0 and contact "12ab" (STF-D05, STF-D09). Selected automatically, `?id=27`.
2. Add Venue "QA Venue A" (Hall, 40, AC): added (twice, from a same-instant double submit, STF-D12).
3. Edited the second venue to "QA Venue B", no seats, Premium: saved.
4. Disabled then enabled QA Venue B: card and "in use" count followed.
5. Made the location private, then public: chip and toast followed.
6. Close permanently: cancel kept it open; confirm closed it. Tabs went Open 11 to 10, Closed 1 to 2; it showed under Closed with a Re-open banner.
7. Search by address, type and contact found it; the empty state showed for nonsense.
8. Reload on `?id=27` kept the selection. Re-open reopened it at once (no confirmation); tiles went to 4 venues in use and 96 seats.
9. Edit Location: renamed to "QA Location STF Edited", contact 9000099061, centre "QA Centre"; a duplicate device ID was refused, `QA-STF-01` accepted.

### 3. Residences

1. Add Residence "QA Residence STF" (Boys, code QA-RES-STF, capacity 3, deposit 1,000, one house QA-RES-STF-01 with capacity 5 and fee 5,000). Created (id 8) despite the capacity mismatch (STF-D10).
2. Allot New Student: a girl was refused, a boy with a place elsewhere was refused, Farhan Ali (Demo) was allotted to QA-RES-STF-01 from today (deposit invoice unticked). Occupancy 1/3.
3. View Residents listed him. Relieve: refund required; relieved with refund 0 and a note. Occupancy 0; he appears under Relieved with the note.
4. Edit: renamed to "QA Residence STF Edited", capacity 5, curfew 21:00 to 06:00 (both times required).
5. Disable (confirmation): left the Active list, lost "Allot New Student"; visible under All statuses. Enable (confirmation): back.
6. Monthly Report for Demo Boys Hostel opened; CSV downloaded; Payments by day shown.

### 4. Leave tracker

1. Day by Day before: tonight Staying 14, On leave 1, Present 13, Pending 1; Demo Boys Hostel 3/4 present, 1 on leave, 1 pending; 30 Nov pending 1.
2. Approved L-19 (Arjun Menon, 28 Nov 5 PM to 29 Nov 10 AM) with a note. Toasts said the warden and owner were not told because WhatsApp is not configured. Pending 5 to 4, Approved 3 to 4.
3. Rejected L-21 (Diya Mohan, 30 Nov to 1 Dec): refused without a reason, accepted with one. Pending 4 to 3, Rejected 1 to 2.
4. Day by Day after: tonight On leave 2, Present 12, Pending 0; Demo Boys Hostel 2/4 present, 2 on leave; 30 Nov pending 0. The header button read "Leave Requests (3 pending)".
5. Database: both rows carry the status, note, `decidedBy` and `decidedOn`. A second decision on L-19 was refused with 409.

### 5. Mentors and instructors

1. Created mentor "QA Mentor STF" (year 1800 and mobile 12345 were accepted, STF-D08). Edited to "QA Mentor STF Edited", 2020, 9000099064, with a PNG photo.
2. Added Farhan Ali (Demo) as a mentee, saw him under View Mentees, removed him with confirmation.
3. Scheduled "QA Audio Room STF" (host QA mentor, 30m, audience Demo IAT 2026 - Concluded, 30 Nov 10:00). It listed as Scheduled.
4. Tried to edit it: there is no edit action (STF-D06). Viewed participants. Cancelled it (Keep kept it; confirm removed it). Nothing was opened live.
5. Created instructor "QA Instructor STF" (phone "abc" accepted), edited it, viewed the profile, deleted it with confirmation.

## Defects

### STF-D01 (Major) Roles & Permissions: no way to create or rename a role
- Screen: `/permission`. Steps: open the page and look for an add or rename control.
- Expected: the page says "Define roles"; a role can be created and labelled. Actual: only existing roles can be selected, edited and deleted.
- Evidence: `createRole` and `updateRole` in `src/lib/rbacApi.js:52,66` are imported nowhere; `POST /api/admin/rbac/roles` works (201).
- Suspected: `src/pages/permissions/PermissionsMatrixTab.jsx` (role list, around line 250).

### STF-D02 (Major) 31 permissions cannot be granted from the matrix
- Screen: `/permission`. Steps: compare the matrix (139 boxes) with `GET /api/admin/rbac/permissions` (170).
- Actual: permissions whose `module`, `page` and `label` are null are not drawn: `locations.view/edit/close`, `venues.view/edit/disable`, all `signage.*`, `schedules.write`, `preparationJourney.*`, `supportChat.unblock`, `attendance.defaultLocation.*`, `attendance.mapping.*`, `attendance.notification.send`, `attendance.pull`.
- Effect: no role other than Super Admin can be given these, although the API enforces them (QA user got 403 on `/location/list` and `/venue/list`).
- Suspected: missing catalogue metadata in `crispr-api/database/seeders/RolesPermissionsSeeder.php`; the tree returns them under module `""`.

### STF-D03 (Major) Residence permissions do not gate what they name
- Steps: give a role `residences.view` + `residences.edit` and call `PATCH /api/admin/residence/8/disable`: 200. Give it `residences.view` + `residences.disable` + `residences.students.edit` instead: disable 403, `POST /residence/map-candidate` 403, `POST /residence/relieve-candidate` 403.
- Expected: "Residences: Disable" (flagged high-risk in the matrix) controls disable/enable; "Residences > Students: Edit" controls allot and relieve.
- Actual: disable/enable and allot/relieve all require `residences.edit`; `residences.disable` gates nothing; `residences.students.edit` gates only leave decisions.
- Suspected: route middleware in `crispr-api/app/Modules/Residence/Routes`.

### STF-D04 (Major) Reset Password acts on one click with no confirmation
- Screen: `/user-accounts`, row kebab > Reset Password. Not clicked (it emails).
- Evidence: `src/pages/permissions/UsersTab.jsx:261-286` calls `resetUserPassword(user.mobile)` straight from the menu click; the service (`AdminAccountService::resetPassword`) replaces the password first and then emails it, "changed even if the mail fails".
- Effect: a slip on the menu, which sits between Edit User and Disable, locks a colleague out and sends a real email.

### STF-D05 (Major) Location saved with blank coordinates as 0,0, permanently
- Screen: `/locations` > New Location. Steps: fill name, contact and address, leave Latitude and Longitude empty, Create Location.
- Expected: both are marked required. Actual: saved; DB `locations.id=27` has `latitude=0.000000, longitude=0.000000`; the edit form says coordinates "cannot be changed later".
- Cause: `src/lib/locationsApi.js:121-124` uses `Number('')`, which is 0 and passes the range check.

### STF-D06 (Major) Mentor Sessions: a scheduled room cannot be edited or rescheduled
- Screen: `/mentor-sessions`. Steps: schedule a room, open its row menu.
- Actual: no Edit; the only way to fix a title, time, host or audience is to cancel and recreate. `updateMentorSession` (`src/lib/mentorSessionsApi.js:84`) is unused; `PATCH /admin/audio-streams/{id}` exists.
- Suspected: `src/pages/MentorSessionsPage.jsx:185-225`.

### STF-D07 (Minor) Pinned pages are never saved to the server
- Steps: pin or unpin any page. Evidence: `PATCH http://127.0.0.1:3004/api/user-profile/update-profile` 404 each time (console "404 Not Found").
- Effect: pins live only in this browser's `localStorage`. Suspected: `src/lib/userStore.js:101` (no such route; the admin profile routes are under `/api/admin/user-profile`).

### STF-D08 (Minor) Mentor and instructor forms accept nonsense contact details and years
- Mentor: year 1800 and mobile `12345` saved (`mentor_profile.id=62` before the edit). Instructor: phone `abc` saved. Neither the form nor `MentorService` (`app/Modules/People/Services/MentorService.php:113-120`) checks format; identical profiles are also allowed (three "Abhijith C S" mentors exist).
- Related: "Inactive Mentor (Demo)" is listed with no status marker or filter.
- Status on 17 December 2026: fixed. Mentor and instructor forms check the mobile (a valid mobile of the chosen country, as for Locations), the email, the graduation year (1950 to this year) and years of experience (0 to 60), inline and again on the server (422). A second active profile with the same mobile is refused (409 `duplicate_mobile`); the same name with the mobile or email of an inactive profile asks to confirm (409 `possible_duplicate`, "Create Anyway"). A value left as it is stored is not checked again, so old bad rows can still have other fields edited. Mentor Profiles and Instructor Portfolio have an Active/Inactive filter and an "Inactive" tag (checked on Thomas Mathai and Inactive Mentor (Demo)).

### STF-D09 (Minor) Location contact number accepts letters
- `12ab` saved for location 27. Front end checks only presence and length (`locationsApi.js:125`); back end is `string|max:15` (`StoreLocationRequest.php:24`).

### STF-D10 (Minor) Residence capacity and contact inconsistencies
- A residence with total capacity 3 and a house of capacity 5 is accepted: the list shows "0 / 3, 3 places" while the house shows "5/5 available" (DB `residence.id=8`, `capacity=3`, `housesBlueprint` capacity 5).
- Alternate Contact left blank on create is stored as the warden's mobile and shows pre-filled on edit.
- Two seeded residences share the code CRG001, so codes are not unique.

### STF-D11 (Minor) Super Admin shows 98 permissions, fewer than Admin (99)
- `/permission`: Super Admin lists 98 ticked of 139; `docs/RBAC.md` says it is synced with the full set. Harmless for access (it bypasses checks) but misleading on the screen.

### STF-D12 (Minor) Create Venue has no same-instant double-submit guard
- Two submit events fired in the same tick created venues 5 and 6 with identical data (`createdAt` equal). The button is disabled only after React re-renders. A human double click is normally slower than that, so this is low risk; the same test on New User produced one row only because the email is unique. Suspected: `LocationsPage.jsx:447` (state flag, no ref).

### STF-D13 (Minor) Search boxes promise more than they search
- User Accounts placeholder says "name, email, mobile, or role": `QA Role` finds nothing (`AdminAccountService::list` matches name, email, mobile).
- Leave Tracker: the companion's mobile (`7000900801`) finds nothing, while the parent's mobile and the companion's name do.

### STF-D14 (Minor) Relieve dialog shows payments from an earlier stay
- Relieving Farhan Ali from QA Residence (allotted today, no invoices) showed "Invoiced 22,000, Paid 22,000, Deposit paid 3,000" from his earlier, already relieved stay at Demo Boys Hostel. Staff working out a refund could count a deposit that was already settled.

### STF-D15 (Minor) Spotlight cannot find Locations, User Accounts or Roles & Permissions
- `getSearchablePages` (`src/lib/spotlightSearch.js:33`) reads only `protectedScreens`; the super-admin routes are declared separately in `App.jsx:365-404`.

### STF-D16 (Minor) Escape does not close several dialogs and drawers
- Closes on Escape: Locations drawers, Leave Tracker drawer, spotlight. Does not: My Profile, Change Password, Logout, New User, Add Residence, New Mentor Profile.

### STF-D17 (Cosmetic) Role delete is labelled "Delete Permission"; "1 permissions"
- `PermissionsMatrixTab.jsx:323` and the heading at line 309.

### STF-D18 (Minor) Wording and confirmation around closing a location
- The action is "Close permanently" and the banner says "Permanently closed", yet the confirmation says it can be re-opened, and Re-open acts at once without asking (`LocationsPage.jsx:669-678`). If re-open should confirm, as described for this release, it does not.

### STF-D19 (Cosmetic) Development wording visible to staff
- Tab title "VegaPilot React Migration" (`app.html`). Mentors description ends "...without changing the legacy workflow." (`MentorProfilesPage.jsx:478`).

### STF-D20 (Cosmetic) Home avatar shows "U"
- `LandingPage.jsx:293` uses `user?.initials || 'U'`; the sidebar derives "AC" from the name.

### STF-D21 (Minor) Unknown routes redirect silently
- `/this-route-does-not-exist` lands on Home with no "page not found" message (`App.jsx:420`), so a mistyped or outdated link gives no feedback.

### STF-D22 (Cosmetic) Small copy and form-state issues
- Leave Tracker description says "CRISP Residences" (`LeaveTrackerPage.jsx:396`, `legacyScreens.js:303`).
- New User field errors stay after the field is corrected, until the next submit.
- Leave Tracker with a reversed date range shows "No Leave Requests Yet" under the correct error line.

## Demo / mock / placeholder findings

- No invented data, mock fallbacks or "coming soon" controls were found on these screens; every list and count came from an API call that returned 200.
- `app.html` title "VegaPilot React Migration" (STF-D19).
- `src/pages/MentorProfilesPage.jsx:478`: migration wording in the page description.
- `src/components/Layout.jsx:200`: stale comment "Temporarily expose Roles & Permissions to every signed-in user" (the code restricts it to super admins).
- `src/lib/userStore.js:101`: preference sync points at an endpoint that does not exist (STF-D07).
- `src/lib/rbacApi.js` `createRole`/`updateRole` and `src/lib/mentorSessionsApi.js` `updateMentorSession`: API clients with no screen using them (STF-D01, STF-D06).
- `crispr-api/docs/RBAC.md` lists permission names (`residence.view`, `users.view`) and role contents that no longer match the catalogue (`residences.view`, 170 permissions).
- `/verify-token` prints the raw session token; it is compiled out of production builds by `import.meta.env.DEV` (not verified on a production build).

## Data created

- Role `QA_ROLE_STF` "QA Role STF" (id 9) with `mentors.view`, `mentors.edit`, `residences.view`.
- Admin user "QA User STF Edited", `qa.user.stf@example.test`, +919000099062 (seq 18), active, role QA Role STF. A 2-hour token was issued for it.
- Location "QA Location STF Edited" (id 27): open, public, coordinates 0,0, centre "QA Centre", device `QA-STF-01`; venues "QA Venue A" (id 5) and "QA Venue B" (id 6).
- Residence "QA Residence STF Edited" (id 8, code QA-RES-STF): enabled, capacity 5, curfew 21:00 to 06:00; allotment id 31 for Farhan Ali (Demo), relieved the same day.
- Leave L-19 approved and L-21 rejected (demo rows), each with a QA note.
- Mentor "QA Mentor STF Edited" (id 62) with a photo on the Bunny test CDN (`mentors/mentors_6b0b0845a6f402.35996195.png`); no mentees.
- Instructor "QA Instructor STF Edited": created then deleted (soft delete). Audio room "QA Audio Room STF": created then cancelled (soft delete; its getstream call may remain).
- **Unintended:** `registered_users.seq=2` renamed to "QA User STF Edited" with the Librarian role added (see the note at the top). Needs restoring.
- Not changed: the shared super admin's name, password, pins (pinned and unpinned Leave Tracker, back to none) and sidebar state.
