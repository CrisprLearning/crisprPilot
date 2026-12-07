# QA: Batches, Schedules and Live Classes

Tested on 28 Nov 2026 against the real local backend (`http://127.0.0.1:3004`, database `crispr_learning`) as super admin, in the built-in browser at `http://127.0.0.1:5173`.
Screens covered: `/batch` (incl. Class Teachers, Batch Students, Add Students, Manage Courses modals), `/batch-detail`, `/batch-performance`, `/live-class-scheduler`, `/live-class-activity-planner`, `/schedule-list`, `/schedules`.
Result counts: **PASS 166, FAIL 41, BLOCKED 2, NOT RUN 7** (216 cases; several failed cases share one defect).
29 defects: 0 Blocker, 5 Major, 16 Minor, 8 Cosmetic. The three workflows run end to end, with the failures listed under Defects.
Most form steps were driven by scripted DOM clicks and React-safe value setters; real pointer clicks, typing, Escape, double-click and drag were used where the input method itself was under test (noted per case).

## Re-test, 2 December 2026

Re-ran all 43 cases that failed or were blocked on 28 Nov, against the current code (frontend `draft-react` plus uncommitted changes, backend `crispr-api` with uncommitted Schedule, LiveClass and Enrollment changes), as super admin in the built-in browser at `http://127.0.0.1:5173`, with API and database checks where the server side was the point. Almost every defect in this area is fixed. **Re-run 43: now PASS 40, still FAIL 2, BLOCKED 1, not re-run 0.** The two failures are BAT-105 (the "How they answer" figures still disagree with the Accuracy KPI, though far less than before) and BAT-247 (a published event still has no read-only detail view; it was BLOCKED before and is now recorded as a defect). BAT-143 stays blocked: the browser pane denies clipboard-write permission, and the app reports the copy failure correctly. BAT-211 could not be run literally because 2 Dec is a Wednesday. The weekend rule was checked by picking Saturday 5 Dec, which switches to the full week. Real keys were used for every Escape case, and real clicks for menus, pickers and rows.

| Case | 28 Nov | 2 Dec | Notes |
|------|--------|-------|-------|
| BAT-003 | FAIL | PASS | Real hover then real click on the round header button: menu (Create New Batch, Class Teachers) stays open. |
| BAT-012 | FAIL | PASS | Two scripted clicks in one tick on Create Batch: one row, `QA Batch Retest 1202` (id 94). |
| BAT-013 | FAIL | PASS | Name `QA Batch Alpha 1128 edited`: inline "A batch named ... already exists. Choose a different name." (server 409 `batch_name_taken`). |
| BAT-024 | FAIL | PASS | Picker on batch 94 lists 22 items, each "Course" or "Test Series"; no book or merchandise. |
| BAT-025 | FAIL | PASS | Not offered in the UI. API `enroll-course-to-a-batch?batchId=94&courseId=38` returns 422 `catalog_type_not_linkable` ("... is merchandise"). |
| BAT-029 | FAIL | PASS | Add Students on batch 94: "5 of 5 seats left", "Showing 1 to 10 of 356 entries", 36 pages (server-paged; no 200 cap). |
| BAT-035 | FAIL | PASS | Batch 80, Demo People Course, Revoke on Aarav Nair: "Revoke Access" confirmation. Cancelled, so access is unchanged. |
| BAT-041 | FAIL | PASS | `Inactive Mentor (Demo)` (mentor_profile 54, status 0) is not in the picker; API `set-batch-class-teachers` returns 422 `teacher_inactive`. |
| BAT-056 | FAIL | PASS | Real Escape: first closes the open picker, second closes Manage Courses; also closed Add Students and Class Teachers. |
| BAT-087 | FAIL | PASS | `/batch-detail?id=80` Performance: Aditi Menon "Not scored yet", TESTS 2, last 11 Nov; band "Not scored yet 1", "No tests yet 0". |
| BAT-101 | FAIL | PASS | Picker options API: 32 batches (29 Active, 3 Frozen, all truly frozen); id 81 and `Demo IAT 2025 - Archived` absent. |
| BAT-104 | FAIL | PASS | "Mean of 1 student's last five tests". |
| BAT-105 | FAIL | FAIL | Contradiction reduced but not gone, see DEF-10 below. |
| BAT-106 | FAIL | PASS | Aditi Menon: "2 tests · last 11 Nov", flag "Not scored yet". |
| BAT-112 | FAIL | PASS | Real click on Aarav Nair's row opens `/student-360?id=5378` with his profile. |
| BAT-129 | FAIL | PASS | Created webinar `QA Live Retest 1202` (YouTube not authorised, "Class created, stream not set up"); reopening Schedule Live gives empty title, host and time. |
| BAT-134 | FAIL | PASS | Same submit was two scripted clicks in one tick: API shows one class (`01M8SK2J18Z01K2AD55C4ETYZH`). |
| BAT-138 | FAIL | PASS | Row menu has Edit Class: title, host, audience, duration and room settings are editable; session type and mode are fixed, with an explanation. Renamed `QA Live Planner 1128` to `QA Live Planner 1128 edited` ("Class Updated"). |
| BAT-141 | FAIL | PASS | Reschedule to 1 Nov 2026 09:00: inline "Start time must be in the future."; input `min` is now. API PATCH with a past `scheduled_at` returns 422 with the field named. |
| BAT-143 | BLOCKED | BLOCKED | Real click on "Copy host room link": toast "Copy failed / Could not access the clipboard." `navigator.permissions` clipboard-write is `denied` in the pane. This is an environment limit, not an app fault. |
| BAT-148 | FAIL | PASS | Create New Meeting then Create New on `QA Live Planner 1128 edited`: "Google Meet is not connected on the server, so a meeting cannot be created automatically..."; link unchanged; no success toast. |
| BAT-149 | FAIL | PASS | Go Live Now opens a confirmation ("Start ... now? The room opens to students straight away..."). Cancelled. |
| BAT-153 | FAIL | PASS | `QA Live Classroom 1128`: "Ran Nov 28, 2026 10:27 PM – 10:27 PM / Was scheduled for Dec 7, 2026 4:00 PM". |
| BAT-159 | FAIL | PASS | "Test 1" shows ONGOING; the new "Other" status filter lists it. |
| BAT-162 | FAIL | PASS | Changed design: live classes are not added to a schedule automatically. The New schedule drawer (and the calendar for schedules in view) shows "Live classes on this day" with "Add to schedule". Added `QA Live Planner 1128 edited` to `QA Retest 1202` (8 Dec) as a linked Live Stream event. It shows on the calendar, and `/schedule-list` shows "1h live". A live class on a day with no schedule is still not shown anywhere in the schedule views. |
| BAT-170 | FAIL | PASS | Header: "Pre-configure polls and quizzes for QA Live Planner 1128 edited (starts Dec 8, 2026 9:00 AM)". With `classId=BOGUS123`: "Live class not found", and both cards are disabled. |
| BAT-180 | FAIL | PASS | Delete on `QA quiz draft 1128`: "Delete Quiz" confirmation. Kept. |
| BAT-181 | FAIL | PASS | Edit opens "Edit Quiz Draft"; changed the timer from 15 to 20 min, "Draft Updated", card shows "20 Minutes Timer". |
| BAT-182 | FAIL | PASS | Dead Publish button removed; each draft says "Not shown to students yet. The host launches it from the live room while the class is live." |
| BAT-191 | FAIL | PASS | 28–29 Nov signage schedules read "4h other", "2h 45m other" and so on, beside their event counts. |
| BAT-194 | FAIL | PASS | From 10 Dec, To 1 Dec: "To cannot be before From.", Apply disabled, To `min` = From. |
| BAT-200 | FAIL | PASS | Edit on the 10 Dec `QA Retest 1202`, name cleared, Save changes: "Please enter a schedule name." |
| BAT-211 | FAIL | PASS | Today is Wednesday, so the weekend opening could not be run. Picking Sat 5 Dec switches to "Week 30 Nov – 6 Dec" (7 days). The code opens a weekend today in the full week (`weekModeFor`). |
| BAT-224 | FAIL | PASS | Course picker lists 4 courses; Demo People Course, then Biology, then The Living World; saved `QA Recorded 1202`. Lookups API: 32 instructors, 11 test series, 19 quizzes, 4 courses. |
| BAT-225 | FAIL | PASS | Exam picker grouped by test series; saved `QA Exam 1202` (Demo IAT Full Mock 1). |
| BAT-226 | FAIL | PASS | Quiz picker lists 18 quizzes; saved `QA Quiz 1202` (Demo Weekly Quiz 1, new instance). |
| BAT-230 | FAIL | PASS | Edit Event, Delete on `QA Exam 1202`: "Delete Event ... This cannot be undone." Confirmed; "Event removed". |
| BAT-231 | FAIL | PASS | `QA Repeat 1202` on Tue 8 Dec, Mon to Fri until 10 Dec: "Added on Tue, 8 Dec 2026 and on 2 more days (2 new schedules created)". API: 8 Dec holds it; new schedules on 9 and 10 Dec. |
| BAT-239 | FAIL | PASS | Teacher filter lists teachers with checkboxes (Akash Raj, Akhil A, ...). |
| BAT-242 | FAIL | PASS | Duplicate 8 Dec to 9 Dec: the QA batch reads "Already in draft "QA Retest 1202" on Wed, 9 Dec 2026." and is not ticked. |
| BAT-243 | FAIL | PASS | Target 2 Nov 2026: "Pick today or a later date. Schedules cannot be set for a past date.", Duplicate disabled, `min` today. API duplicate to 2 Nov returns 422 `past_date`. |
| BAT-246 | FAIL | PASS | End 16:00 before start 16:15 shows "End time must be after start."; setting end 17:00 clears it at once. |
| BAT-247 | BLOCKED | FAIL | Click on `QA Physics Lecture` in published `QA Schedule 1128`: only the toast "Read-only / This schedule is published."; no detail view (DEF-30). |

### Still open

- **DEF-10** (now Cosmetic, was Minor). On `/batch-performance?batchIds=80` the KPI reads "64% Accuracy, right answers of the questions asked". "How they answer", with the same wording, shows Right 47 of 70 (67%) and "Accuracy on attempted 40%". The section now explains that 50 of the 70 questions come from count-only reports, and the KPI turns out to be the mean of each student's accuracy (Aarav 64%). The page still shows three "accuracy" numbers that don't match under near-identical labels. API: `overall.accuracy 64`, `questions {asked 70, correct 47, breakdownAsked 20, accuracy 40}`.
- **DEF-30 (new, Minor). A published schedule's event cannot be opened read-only.**
  - Screen: `/schedules`, a published schedule.
  - Steps: open `QA Schedule 1128` (published, 2 Dec) and click the event `QA Physics Lecture`.
  - Expected: a read-only view of the event (type, times, instructor, venue, linked course, exam or quiz, start code).
  - Actual: only the toast "Read-only / This schedule is published."; no detail opens. To see anything not printed on the card, an admin has to convert the schedule to a draft, which unpublishes it from students.
  - Evidence: re-test of BAT-247, 2 Dec.
- **DEF-26** is closed by design (live classes surface as a notice and are added on purpose). One gap remains, noted under BAT-162: a live class on a day with no schedule is not visible in the schedule views.

### Data created (2 Dec)

- Batch `QA Batch Retest 1202` (id 94, upcoming 15 Dec 2026 to 30 Jun 2027, IAT 2027, Offline, Crispr Classroom, 5 seats, no students, courses or teachers).
- Live class `QA Live Retest 1202` (`01M8SK2J18Z01K2AD55C4ETYZH`, webinar, status Created, 20 Dec 2026 10:00, all registered students). It was not cancelled, to avoid any student notice.
- Edited: live class `01M8HHERFJN2GTBVD4NJ70KVWY` renamed to `QA Live Planner 1128 edited`; its quiz draft `QA quiz draft 1128` timer changed from 15 to 20 minutes.
- Schedules (drafts, batch 80): `QA Retest 1202` on 8 Dec (`01M8SK5JDNSVSWJ6FCDZQZYTWR`; events: Live Stream linked to the QA live class, `QA Recorded 1202`, `QA Quiz 1202` with a new instance of Demo Weekly Quiz 1, `QA Repeat 1202`), and on 9 Dec (`01M8SKAKMDVNBQ695N6H5T5E8T`) and 10 Dec (`01M8SKAKMJYVC5JSS1GZ141KDG`), each with `QA Repeat 1202`. Event `QA Exam 1202` was created and deleted.
- Nothing was sent and no file was uploaded. Google Meet "Create New" was tried; the server refused because Meet is not connected.


### Owner decisions and changes after the re-test (2 December 2026)

| Item | Decision | Outcome |
|---|---|---|
| BAT-105 / DEF-10 | Fix | Accuracy is correct ÷ attempted everywhere it is called accuracy (KPI, section, each student). "Correct of all questions" is shown separately. Batch 80 now reads 40% in all three places, 67% correct of all questions. A batch whose reports do not record attempted questions shows no accuracy figure. |
| BAT-247 / DEF-30 | Fix | Clicking an event in a published schedule opens a read-only detail view (type, time, linked item, instructor, venue, live class, batches). Events store no repeat rule, so the view says each repeated day is its own event. Not clicked in the browser. |

## Second re-test, 2 December 2026

Re-ran, in the built-in browser at `http://127.0.0.1:5173` as super admin with API and database checks, the two cases still failing after the first re-test, the one still blocked, and the two owner fixes built since. Both fixes hold: Batch Performance now shows one accuracy figure (40% on batch 80) in the KPI, in "How they answer" and on the student row, with "Correct of all questions" shown apart, and a published event now opens a read-only detail view. BAT-143 stays blocked by the pane's clipboard permission. **Checked 5 (3 cases, 2 owner changes; DEF-10 and DEF-30 are covered by them): PASS 4, still FAIL 0, BLOCKED 1, N/A (owner decision) 0.** No new defect.

| Item | Before | Now | Notes |
|---|---|---|---|
| BAT-105 / DEF-10 | FAIL | PASS | `/batch-performance?batchIds=80`: KPI "40% Accuracy, right answers of the questions attempted"; How they answer: "Correct of all questions 67.1% (47 right of 70 asked)", "Attempt rate 50% of 20 questions with answers on record", "Accuracy 40%"; Aarav Nair row Accuracy 40%. API `overall.accuracy 40`, `questions.accuracy 40`, `correctPercent 67.1`. Batches 41, 42, 83 and 11 also show KPI accuracy equal to section accuracy. |
| Owner change BAT-105 (no accuracy when attempts are not recorded) | n/a | PASS (partly verified) | Batches with no tests (e.g. 49, 2, 43) return `accuracy null` and the page shows no figure. No batch on this database has only count-only reports, so that exact case could not be exercised. |
| BAT-247 / DEF-30 | FAIL | PASS | `/schedules`, 2 Dec column switched to `QA Schedule 1128` (published, `01M8HHQ7W1CQZTRGHA8BH4ZGNQ`) with the column's schedule picker; real click on `QA Physics Lecture` opens a dialog: Type Classroom Lecture, When Wed 2 Dec 10:00–11:00 (1h), Instructor Anil Varghese (Demo), Venue dgdg, Repeats "Each day of a repeated event is saved as its own event...", Schedule `QA Schedule 1128 · QA Batch Alpha 1128 edited`, note "This schedule is published, so its events cannot be changed here..."; only a Close button. Real Escape closes it. |
| Owner change BAT-247 (linked item / live class fields) | n/a | PASS (partly verified) | No published event on this database links a course, exam, quiz or live class (DB query returned none), so those rows of the view were not seen. |
| BAT-143 | BLOCKED | BLOCKED | `navigator.permissions` clipboard-write is still `denied` in the pane. Environment limit. |

### Still open

- Nothing new. The BAT-162 gap noted in the first re-test (a live class on a day with no schedule is not shown in the schedule views) was not re-checked and stands as recorded.

### Data created (second re-test)

- None. Nothing was sent, saved or deleted.

## Test cases

Result legend: `PASS`, `FAIL`, `BLOCKED (reason)`, `NOT RUN (reason)`. Defect IDs refer to the Defects section.

### Batch Management (`/batch`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| BAT-001 | Page loads | Open `/batch` | Title, description, table of batches; no console errors; `list-batches` 200 | PASS | 10 of 23 rows, `GET /admin/enrollment/list-batches?page=1&size=10&sortBy=name&sortOrder=ASC` |
| BAT-002 | Header actions menu | Hover the round button | Menu lists Create New Batch, Class Teachers | PASS | |
| BAT-003 | Header menu by click | Move the pointer onto the round button and click it | Menu stays open | FAIL | Hover opens it, the click then toggles it shut (DEF-25) |
| BAT-004 | Create: required fields | Create New Batch, press Create Batch with an empty form | Inline errors on name, students, prep journey type, year, type; no request | PASS | Toast "Please fix the highlighted fields." |
| BAT-005 | Create: whitespace name | Name of spaces only, submit | "Batch name is required." | PASS | |
| BAT-006 | Create: strength 0 / 2.5 | Number of Students 0, then 2.5 | "Must be a whole number, at least 1." | PASS | |
| BAT-007 | Create: conclude before commence | Commence 10 Dec 2026, Conclude 1 Dec 2026 | "Conclude date must be on or after the commence date." | PASS | |
| BAT-008 | Create: dates optional | Leave both dates empty | No error for dates | PASS | |
| BAT-009 | Create: dropdown options | Open Prep Journey Type, Year, Type | IAT/NEST; years; Offline/Online | PASS | Years 2025 to 2029 |
| BAT-010 | Create: offline needs location | Type Offline, no location, submit | Location field appears; "Select a location for offline batches." | PASS | |
| BAT-011 | Create: happy path | Name `QA Batch Alpha 1128`, 5 seats, 20 Nov 2026 to 30 Jun 2027, IAT 2027, Offline, Crispr Classroom | Toast "Batch Created", row in list | PASS | DB `candidate_batches` id 80, strength 5, `fk_id_locations` 3 |
| BAT-012 | Create: double submit | Fire two clicks on Create Batch in the same tick (scripted) | One batch | FAIL | Two rows (ids 80, 81). A real double-click on Update Batch sent one request, so only a scripted double fire reproduces it (DEF-24) |
| BAT-013 | Duplicate batch name | Create a batch with an existing name | Rejected or warned | FAIL | Server accepts identical names (DEF-24) |
| BAT-014 | Search by name | Type `QA Batch` (real typing) | One debounced request with `searchKey`; matching rows | PASS | |
| BAT-015 | Search by description | Type `last year` | Demo IAT 2026 - Concluded | PASS | |
| BAT-016 | Search empty state | Type `zzzqqq` | "No Batches Found" | PASS | |
| BAT-017 | Status filter | Frozen / Not frozen / Archived / All | Rows match | PASS | Frozen 3, Not frozen 21, Archived shows archived only |
| BAT-018 | Type filter | Offline / Online | Rows match | PASS | Offline 19, Online 5 (API meta total 5) |
| BAT-019 | Sorting | Click Batch Name, Students, Commence, Conclude headers twice | ASC then DESC | PASS | |
| BAT-020 | Pagination | Next, page 3, Previous | Correct ranges; Next disabled on last page | PASS | "Showing 21 to 24 of 24" |
| BAT-021 | Page size | Show 10 / 20 / 50 / 200, also from page 3 | Resets to page 1, shows all | PASS | |
| BAT-022 | Row kebab menu | Open a row's kebab | Open Batch Page, View Students, View Attendance, View Performance, Manage Courses, Add Students, Class Teachers, Modify Batch Details, Archive, Freeze | PASS | |
| BAT-023 | Manage Courses: empty state | Manage Courses on a new batch | "No course or test series is linked"; Link button disabled until a pick | PASS | |
| BAT-024 | Manage Courses: picker content | Open the picker | Only courses and test series | FAIL | Lists books and merchandise as "Course" (DEF-05) |
| BAT-025 | Link a non-course item | Pick `Demo Crispr Hoodie`, Link & Give Access | Rejected | FAIL | Linked; toast "Course Linked" (DEF-05) |
| BAT-026 | Unlink: preview and cancel | Unlink, read counts, Cancel | Preview with lose/keep/no access counts; nothing changes | PASS | |
| BAT-027 | Unlink: confirm | Unlink, confirm | Toast "Course Unlinked", list updated | PASS | |
| BAT-028 | Link course and test series | Link `Demo People Course (Demo)` and `Demo IAT 2027 - Test Series` | Both listed; removed from picker | PASS | DB `enrolledCourses` `["30","31"]` |
| BAT-029 | Add Students: list | Add Students on the batch | Active students not in batch; seats left shown | FAIL | Lists only the first 200 of 344 active students, "of 200 entries" (DEF-12) |
| BAT-030 | Add Students: search | Search `(Demo)`, then `zzzznomatch` | Server-side filter, empty state | PASS | |
| BAT-031 | Add Students: seat cap | 5 seats left, tick "Select all on this page" | Only 5 selected, the rest disabled | PASS | Button reads "Add 5 Students" |
| BAT-032 | Add Students: save | Select 3, Add 3 Students | Toast with count and pending-access note; Batch Students opens on "Waiting for access" | PASS | 3 added; list shows 2 / 5 after later removal |
| BAT-033 | Give access to one student | Give access on a waiting student | Access given, counts drop | PASS | "2 enrollments activated in 2 courses." |
| BAT-034 | Access and course filters | All students / Has access / Waiting; pick one course | Rows and column change | PASS | |
| BAT-035 | Revoke access | Pick a course, press Revoke | Confirmation, then revoked | FAIL | Revokes on a single click, no confirmation (DEF-14) |
| BAT-036 | Give access to all | Press Give access to all | Everyone gets access, banner goes | PASS | "3 enrollments activated in 2 courses." |
| BAT-037 | Remove student: preview | Tick one student, Remove Selected | Preview with per-course revoke counts | PASS | Remove Selected disabled with none ticked |
| BAT-038 | Remove student: confirm | Remove and Revoke Access | Student removed, enrollments revoked, seat count updated | PASS | List shows 2 / 5 |
| BAT-039 | Tag teacher: picker | Tag teacher on a row | Instructors and mentors with search | PASS | 69 options; search and "No match" work |
| BAT-040 | Tag teacher: save | Pick an instructor and a mentor, Save | Toast; avatars in the row | PASS | Save disabled until a change |
| BAT-041 | Tag teacher: inactive person | Pick `Inactive Mentor (Demo)`, Save | Not offered or rejected | FAIL | Saved and shown (DEF-18; status inferred from the name only) |
| BAT-042 | Tag teacher: remove one | Reopen, Remove one, Save | Removed | PASS | |
| BAT-043 | Edit: prefilled | Modify Batch Details | All fields prefilled | PASS | |
| BAT-044 | Edit: capacity below members | Set seats 1 with 2 members | "This batch already has 2 students; it cannot be smaller." | PASS | |
| BAT-045 | Edit: save, real double-click | Change name, seats 6, description, conclude date; double-click Update Batch (real pointer) | One request, row updated | PASS | One `POST update-batch?id=80` 200 |
| BAT-046 | Freeze | Freeze Batch, Cancel; again, confirm | Cancel keeps it; confirm shows Frozen and disables edit actions | PASS | |
| BAT-047 | Frozen: server guard | `POST update-batch` on a frozen batch (curl) | 409 `batch_frozen` | PASS | |
| BAT-048 | Unfreeze | Unfreeze Batch, confirm | Active again | PASS | |
| BAT-049 | Archive | Archive Batch, confirm | Leaves the list, shown under Archived, read-only menu with Unarchive | PASS | |
| BAT-050 | Unarchive | Unarchive Batch | Active again | NOT RUN (kept QA Batch Dup 1128 archived as test data) | |
| BAT-051 | View Attendance | Kebab, View Attendance, keep today, View Attendance | Opens Offline Attendance filtered to batch and date | PASS | `/offline-attendance?from=2026-11-28&to=2026-11-28&batches=41` |
| BAT-052 | View Performance | Kebab, View Performance | `/batch-performance?batchIds=<id>` | PASS | |
| BAT-053 | View students / pending chip | Click the student count; click "n without access" | Batch Students opens; chip opens it on Waiting for access | PASS | |
| BAT-054 | Deep link edit | Open `/batch?edit=80` | Edit modal opens, `edit` removed from URL | PASS | |
| BAT-055 | Deep link edit, locked batch | Open `/batch?edit=81` (archived) | Toast "Batch Locked", no modal | PASS | |
| BAT-056 | Escape closes modal | Press Escape with a batch modal open (real key) | Modal closes | FAIL | Stays open; backdrop click and Cancel close it (DEF-13) |
| BAT-057 | Backdrop / Cancel close | Click backdrop; Cancel | Modal closes | PASS | |
| BAT-058 | Class Teachers overview | Actions, Class Teachers | Teachers with contact and active batches; untagged active batches | PASS | "9 class teachers across 20 active batches", 12 untagged |
| BAT-059 | Class Teachers: search | Search `QA Batch`, then a non-match | Filtered; "No class teachers match your search." | PASS | |
| BAT-060 | Class Teachers: Tag from overview | Click Tag on an untagged batch, Cancel | Picker opens for that batch; Cancel returns | PASS | |
| BAT-061 | API errors | `batch-details?batchId=999999`; call without token (curl) | 404 `not_found`; 401 | PASS | |

### Batch detail (`/batch-detail?id=`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| BAT-070 | Page loads | Open `/batch-detail?id=80` | Header matches Batch Management; no console errors | PASS | Name, Active, 2 / 6, IAT 2027, Crispr Classroom, 20 Nov 2026 to 15 Jul 2027, both teachers |
| BAT-071 | Overview cards | Read Capacity, Attendance, Performance, Course Access, Top Performers | Match `batch-overview` | PASS | Figures are the students' own history, including days before they joined this batch |
| BAT-072 | Attendance card 7d / 30d | Toggle | Figures change | PASS | |
| BAT-073 | Students tab | Open | Members with contact, added on, course access | PASS | |
| BAT-074 | Students: search | Name, mobile, non-match | Filtered; "No Matching Students" | PASS | |
| BAT-075 | Students: access filters | All / With access / Pending access | Filtered | PASS | |
| BAT-076 | Students: sort | Click Student header twice | Order flips | PASS | |
| BAT-077 | Manage Students | Press Manage Students | Batch Students modal | PASS | |
| BAT-078 | Add Student | Press Add Student | Add Students modal with seats left | PASS | |
| BAT-079 | Courses tab | Open | Linked items with access counts | PASS | 2 items, 2 with access, 0 pending |
| BAT-080 | Assign / Remove Courses | Press the button | Manage Courses modal | PASS | |
| BAT-081 | Quizzes / Exams tab | Open | Quizzes limited to the batch; recent papers with turnout and averages | PASS | 4 recent papers |
| BAT-082 | Attendance tab: ranges | Last 7 days / 30 days / This month / Last month | Range and class days change | PASS | |
| BAT-083 | Attendance: CSV | Press CSV | File downloads | PASS | `qa-batch-alpha-1128-edited-attendance-2026-10-30-to-2026-11-28.csv` |
| BAT-084 | Attendance: PDF | Press PDF | Print view opens | PASS | `window.open` called; content not inspected |
| BAT-085 | Attendance: Day Register | Press Day Register | Offline Attendance for the batch, today | PASS | |
| BAT-086 | Performance tab | Open | Summary, bands, ranked table | PASS | Matches `batch-performance` |
| BAT-087 | Performance: student with unscored tests | Read the row of a student whose papers have no total marks | Not labelled as having no tests | FAIL | "No tests yet" beside TESTS 2 (DEF-09) |
| BAT-088 | Performance: band filter | Click High (75%+) | Table filters | PASS | |
| BAT-089 | Performance: CSV / PDF | Press both | CSV downloads; print view opens | PASS | `qa-batch-alpha-1128-edited-performance.csv` |
| BAT-090 | Teachers tab | Open; Assign Class Teachers | Tagged teachers; picker opens | PASS | |
| BAT-091 | Activity tab | Open; filter Students, Access, Courses, Batch, Teachers | Every earlier action logged with actor and time | PASS | 19 entries; 4 + 6 + 4 + 3 + 2 |
| BAT-092 | Tab deep link | Open `?id=80&tab=performance` | That tab selected | PASS | |
| BAT-093 | More: Freeze / Unfreeze | More, Freeze, confirm; More, Unfreeze, confirm | Frozen banner, Add Student and Edit Batch disabled; then Active | PASS | |
| BAT-094 | Edit Batch | Press Edit Batch | `/batch` with the edit modal | PASS | |
| BAT-095 | Unknown / missing id | `?id=999999`; no id | "Batch not found" with Retry; "No batch was chosen." | PASS | |
| BAT-096 | Archived batch | Open `?id=81` | Archived badge, read-only note | PASS | |
| BAT-097 | More: Archive from detail | More, Archive Batch | Archived | NOT RUN (covered from the list; kept the batch active) | |

### Batch Performance (`/batch-performance`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| BAT-100 | Page loads | Open | Course and Batches pickers, quick batch chips; `options` 200 | PASS | Print report disabled until a selection |
| BAT-101 | Batch picker content | Open Batches | Archived batches left out | FAIL | Archived batches listed and labelled "frozen" (DEF-11) |
| BAT-102 | Pick one batch | Tick QA Batch Alpha | URL `?batchIds=80`; report matches batch detail | PASS | 2 students, 86%, attendance 50% |
| BAT-103 | Pick a course | Open `?courseId=30` | All batches of the course | PASS | 4 batches, 20 students, includes the QA batch |
| BAT-104 | Headline grammar | Read "Mean of ..." with 1 student | "1 student's last five tests" | FAIL | "1 student' last five tests" (DEF-20) |
| BAT-105 | How they answer | Read the section | Consistent with the Accuracy KPI | FAIL | Right 43 (100%), attempt rate 0%, accuracy NA, KPI 86% (DEF-10) |
| BAT-106 | Students table: no-score row | Read a student with tests but no score | Consistent label | FAIL | "2 tests · last 11 Nov" with flag "No tests" (DEF-09) |
| BAT-107 | Needs attention filter | Click the chip | Table filters | PASS | |
| BAT-108 | Sort | Click Score header | Sorted | PASS | |
| BAT-109 | Export CSV | Press Export CSV | `batch-performance.csv` | PASS | |
| BAT-110 | Print report | Press Print report | Browser print | PASS | `window.print` called |
| BAT-111 | Test row link | Click a recent test row | Attempt report | PASS | `/quiz-attempt-report?quiz=15` |
| BAT-112 | Student row link | Click a student row | That student's Student 360 | FAIL | Opens `/student-360?id=DEMO-BATCH-001`, page stays empty (DEF-03) |
| BAT-113 | API errors | `?batchIds=999999`; no selection (curl) | 404; 400 "Select a batch or a course" | PASS | |
| BAT-114 | Clear all | Press Clear all in the picker | Back to the empty state | NOT RUN (time) | |

### Live Class Scheduler (`/live-class-scheduler`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| BAT-120 | Page loads | Open | Table of classes; `GET /admin/live-classes` 200; single action shown as a plain "Schedule Live" button | PASS | 12 rows before testing |
| BAT-121 | Form: title required | Schedule Live, submit empty | Blocked | PASS | Native `required` on title |
| BAT-122 | Form: host required | Title only, submit | "Please select a host." | PASS | |
| BAT-123 | Form: time required | No start time, not instant | "Please provide a schedule time." | PASS | |
| BAT-124 | Form: batch required | Selected batches, none picked | "Please pick at least one batch." | PASS | |
| BAT-125 | Form: batch picker | Open the picker | Active and frozen batches, archived left out | PASS | |
| BAT-126 | Form: duration and mode options | Open both | 30m to 4h; YouTube Live, Google Meet | PASS | |
| BAT-127 | Create: past start time | Start 1 Nov 2026 10:00 | Rejected | PASS | Toast "Validation failed: must be in the future" with no field name (DEF-21) |
| BAT-128 | Create: webinar (YouTube) | Title `QA Live Webinar 1128`, host, batches, 5 Dec 2026 10:00, 30m | Saved as Created because YouTube is not connected | PASS | Expected locally; DB `status` created, `scheduledAt` 04:30 UTC, 2 rows in `live_classes_batches` |
| BAT-129 | Form reset after stream error | Reopen Schedule Live after BAT-128 | Empty form | FAIL | Old title, host, batches and time still filled (DEF-08) |
| BAT-130 | Create: classroom audience warning | Live classroom, pick Demo Live - Large Batch | Warning above 150 students | PASS | "This audience has 163 students, but Google Meet takes 150." |
| BAT-131 | Create: Meet link format | `https://zoom.us/j/123` | Rejected | PASS | |
| BAT-132 | Create: classroom with link | `QA Live Classroom 1128`, QA batch, Meet link, 7 Dec 2026 15:00 | Scheduled, LINK SET, Host Access dialog opens | PASS | |
| BAT-133 | Create: open for all, toggles on | `QA Live Planner 1128`, Open for all, three room toggles on | Scheduled | PASS | |
| BAT-134 | Create: double submit | Two scripted clicks in one tick | One class | FAIL | Two identical classes created; real double-click not tried (DEF-24) |
| BAT-135 | Form reset after success | Reopen the form | Empty | PASS | |
| BAT-136 | Go live instantly | Tick Go live instantly, save | Class goes live at once | NOT RUN (covered by Go Live Now) | |
| BAT-137 | Row menu by status | Open the menu on created, scheduled, live, completed, cancelled rows | Actions fit the status | PASS | Cancelled rows have no menu |
| BAT-138 | Edit a class | Look for an edit action | Title, host, audience, duration editable | FAIL | Only Reschedule exists (DEF-06) |
| BAT-139 | Reschedule: empty | Clear the time, submit | Blocked | PASS | Native `required` |
| BAT-140 | Reschedule: future | New time 6 Dec 2026 11:30 | Row updated, toast | PASS | |
| BAT-141 | Reschedule: past | New time 1 Nov 2026 09:00 (created class) and 2 Nov 2026 09:00 (scheduled class) | Rejected | FAIL | Both accepted (DEF-02) |
| BAT-142 | Host access dialog | Host Link & Start Secret | Link, masked secret, reveal, copy, replace | PASS | Link host is `https://rooms.crisprlearning.com/` |
| BAT-143 | Copy buttons | Copy host room link | Copied toast | BLOCKED (clipboard needs a focused window; the pane was in the background) | Toast "Could not access the clipboard." |
| BAT-144 | Replace link | Replace Link, confirm | New link and secret | PASS | |
| BAT-145 | Stream Setup (OBS) | Open on the webinar; Provision Stream | "Stream not provisioned"; provisioning error shown | PASS | "YouTube channel is not authorised" (expected locally) |
| BAT-146 | Google Meet Link: bad link | Enter `https://example.com/x`, Save Link | Inline error | PASS | |
| BAT-147 | Google Meet Link: save | Enter a new Meet link, Save Link | Saved | PASS | DB `meetUrl` updated |
| BAT-148 | Create New Meeting, Meet not connected | Create New Meeting, confirm | Error that Meet is not connected | FAIL | 200, toast "Google Meet link saved", link unchanged (DEF-07) |
| BAT-149 | Go Live Now | Press Go Live Now on a scheduled classroom | Confirmation, then live | FAIL | Goes live on a single click (DEF-14) |
| BAT-150 | Live row menu | Open the menu on the live class | Attendance report, End Class, Cancel Class | PASS | |
| BAT-151 | Attendance report | Open on the class | Report or empty state | PASS | "Nobody joined this class" |
| BAT-152 | End Class | End Class, Cancel; again, confirm | Stays live; then Completed | PASS | DB `startedAt` and `endedAt` set |
| BAT-153 | Completed row | Read the row | Shows when it ran | FAIL | Shows the future scheduled time, 7 Dec 2026 4:00 PM (DEF-22) |
| BAT-154 | Cancel scheduled class | Cancel Class, Keep Class; again, confirm | Kept; then Cancelled | PASS | |
| BAT-155 | Cancel created class | Cancel the webinar | Cancelled | PASS | |
| BAT-156 | Feedback Summary link | Completed row, Feedback Summary | Opens feedback summary | NOT RUN (other area) | |
| BAT-157 | Search | `QA Live`, `kavya`, `zzzz` | Title and host search; empty state with Clear | PASS | |
| BAT-158 | Status filter | Each status | Rows match | PASS | Cancelled 3, Live 4, Completed 4, Scheduled 4, Created 0 |
| BAT-159 | Unknown status row | Read row "Test 1" | A status label | FAIL | Status `ongoing` renders blank and matches no filter (DEF-22) |
| BAT-160 | Mode filter | YouTube Live / Google Meet / System | Rows match | PASS | 5 / 5 / 6 |
| BAT-161 | Pagination | Page size options; API `per_page=5&page=2` (curl) | Correct pages | PASS | UI could not reach page 2: 16 rows, smallest page size 20 |
| BAT-162 | Appears in schedules | Look for the QA classes on `/schedule-list` and `/schedules` | Live classes shown on their day | FAIL | Not shown anywhere in the schedule views (DEF-26) |
| BAT-163 | Plan Activity | Row menu, Plan Activity | Planner opens with `classId` | PASS | |

### Live Class Activity Planner (`/live-class-activity-planner`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| BAT-170 | Page loads | Open from a class | Class named in the header; drafts listed | FAIL | Header shows the raw class id (DEF-19) |
| BAT-171 | Poll: validation | Save with empty question; empty options | "Poll question cannot be empty."; "All options must be filled." | PASS | |
| BAT-172 | Poll: add / remove options | Add four, remove three | Count follows | PASS | |
| BAT-173 | Poll: save | Question and 3 options, Save as Draft | Draft card, count 1 | PASS | |
| BAT-174 | Quick View | Quick View on the poll and the quiz | Content shown | PASS | |
| BAT-175 | Quiz: validation | Empty title; empty question; empty options | One message each | PASS | |
| BAT-176 | Quiz: duration 0 / -5 | Save | Rejected | PASS | Server message "must be 1..120" with no field name (DEF-21) |
| BAT-177 | Quiz: bad image URL | Image URL `not-a-url` | Rejected | PASS | "must be a URL ≤2048 chars" |
| BAT-178 | Quiz: save | Two questions, correct options, 15 minutes | Draft card "15 Minutes Timer, 2 Questions" | PASS | DB `live_class_activities` type quiz, status draft |
| BAT-179 | Drafts persist | Reload | Both drafts listed | PASS | |
| BAT-180 | Delete draft | Press Delete | Confirmation, then removed | FAIL | Removed on a single click (DEF-14); DB `deleted` 1 |
| BAT-181 | Edit draft | Look for an edit action | Draft editable | FAIL | No edit; delete and recreate only (DEF-19) |
| BAT-182 | Publish | Press Publish | Publishes, or explains where to publish | FAIL | Button is permanently disabled, no hint (DEF-19) |
| BAT-183 | No class / unknown class | Open without `classId`; with `classId=NOPE123` | Error with Retry | PASS | "No class selected."; "Live class not found" |
| BAT-184 | Back to Scheduler | Press it | Returns to the scheduler | NOT RUN (time) | |

### Schedules list (`/schedule-list`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| BAT-190 | Page loads | Open | Today's schedules grouped by day; plain "New schedule" button | PASS | 3 schedules, 6 events |
| BAT-191 | Row summary | Read the line under a schedule name | Summary of its events | FAIL | "No events yet" beside an Events count of 3 on the seeded signage schedules (DEF-23) |
| BAT-192 | Date preset: Tomorrow | Pick Tomorrow | Tomorrow's schedules | PASS | |
| BAT-193 | Date range | From 1 Dec to 4 Dec 2026, Apply | Schedules grouped per day | PASS | |
| BAT-194 | Date range: To before From | From 10 Dec, To 1 Dec, Apply | Blocked with a clear message | FAIL | Applied; raw toast "`to` must be >= `from`." (DEF-16) |
| BAT-195 | Search | Non-match; batch name | Empty state; rows | PASS | |
| BAT-196 | Batch filter | Pick a batch; back to All batches | Rows filter | PASS | |
| BAT-197 | New schedule | Press New schedule | Calendar opens with the New schedule drawer | PASS | |
| BAT-198 | View / View day on calendar | Press either | Calendar on that day | PASS | |
| BAT-199 | Edit disabled when published | Read Edit on a published row | Disabled with a reason | PASS | "Published schedules cannot be edited" |
| BAT-200 | Edit: empty name | Clear the name, Save changes | Error message | FAIL | Nothing happens, no message (DEF-17) |
| BAT-201 | Edit: move onto a taken date | Change the date to a day where the batch already has a schedule | Blocked | PASS | "Batch conflict: QA Batch Alpha 1128 edited is already in ..." |
| BAT-202 | Edit: rename and copy events | New name, copy events from the 2 Dec schedule | Saved with copied events | PASS | "Copied 2 event(s)."; row shows 3 events |
| BAT-203 | Cancel schedule | Cancel, Keep; again, Cancel schedule | Kept; then removed | PASS | DB `schedules.deleted` 1 |
| BAT-204 | Published row in list | Publish on the calendar, return | PUBLISHED, summary line | PASS | "2h 15m classes" |

### Schedule calendar (`/schedules`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| BAT-210 | Page loads | Open | Mini month, filters, grid | PASS | |
| BAT-211 | Default view includes today | Open on Saturday 28 Nov 2026 | Today visible | FAIL | Opens on "Work week 23–27 Nov"; today's three schedules are hidden (DEF-15) |
| BAT-212 | New schedule: name required | Submit empty | "Please enter a schedule name." | PASS | |
| BAT-213 | New schedule: taken batches | Read the batch list for a date | Batches already scheduled that day are disabled with a reason | PASS | |
| BAT-214 | New schedule: create | `QA Schedule 1128`, 2 Dec 2026, QA batch | Draft created and focused | PASS | DB `schedules`, `published` 0 |
| BAT-215 | New schedule: copy source | Open "Copy events from" | Other schedules listed | PASS | |
| BAT-216 | Publish without events | Publish Now on an empty draft | Blocked | PASS | "Add events before publishing." |
| BAT-217 | Add event: open | Click an empty slot (real click) | New Event drawer with that time | PASS | |
| BAT-218 | Add event: end before / equal to start | End 09:00 with start 10:00; end 10:00 | "End time must be after start." | PASS | |
| BAT-219 | Add event: type rules | Classroom Lecture without instructor, then without venue | One message each | PASS | |
| BAT-220 | Add event: instructor and venue search | Type in both | Suggestions | PASS | Venue list holds junk rows `ok`, `dgdg` |
| BAT-221 | Add event: save | `QA Physics Lecture` 10:00 to 11:00 | On the grid | PASS | `POST .../events` 201 |
| BAT-222 | Add event: overlap | 10:30 to 11:30 on the same schedule | Blocked | PASS | "Time overlap: Clashes with "QA Physics Lecture"." |
| BAT-223 | Event type fields | Switch through the seven types | Fields fit the type | PASS | |
| BAT-224 | Recorded Lecture | Open the Course picker | Courses, modules, chapters | FAIL | Empty; the type cannot be saved (DEF-01) |
| BAT-225 | Online Exam | Open the Exam picker | Test series exams | FAIL | Empty (DEF-01) |
| BAT-226 | Online Quiz | Open the Quiz picker | Quizzes | FAIL | Empty (DEF-01) |
| BAT-227 | Live Stream | Search a host | Suggestions | PASS | Free text; no link to the Live Class Scheduler |
| BAT-228 | Edit event | Click an event, change title, type and time | Saved | PASS | Overlap on edit is blocked too |
| BAT-229 | Move event by drag | Drag an event two hours later (real drag) | Moved | PASS | "Event moved 4:00 PM – 5:15 PM" |
| BAT-230 | Delete event | Edit Event, Delete | Confirmation, then removed | FAIL | Removed on a single click (DEF-14) |
| BAT-231 | Recurring event | Repeat this event, Mon to Fri until 16 Dec, from a Wed 2 Dec schedule | Event on 2 Dec and every chosen day after | FAIL | 10 new schedules for 3 to 16 Dec; nothing on 2 Dec (DEF-04) |
| BAT-232 | Recurring: until limit | Read the Until field | Capped at 30 days from start | PASS | `max` 2027-01-01 |
| BAT-233 | Publish | Publish Now, Publish schedule | PUBLISHED; button becomes Convert to Draft | PASS | |
| BAT-234 | Published is read-only | Click a slot and an event | Refused | PASS | "This schedule is published."; server 409 `published_immutable` |
| BAT-235 | Convert to Draft | Press it | DRAFT again | PASS | No confirmation |
| BAT-236 | View modes | Day / Work week / Week | Columns change | PASS | |
| BAT-237 | Navigation | Previous, Next, Today, mini calendar day | Range follows | PASS | |
| BAT-238 | Filter: event type | Tick Discussion | Only discussions | PASS | |
| BAT-239 | Filter: teacher | Open the Teacher filter | Teachers to tick | FAIL | Panel is empty (DEF-01) |
| BAT-240 | Filter: venue, batch | Tick one of each | Events filter | NOT RUN (time) | |
| BAT-241 | Schedule menu | Click a schedule name in a column header | Edit Details, Duplicate Schedule, Publish, Delete | PASS | |
| BAT-242 | Duplicate: taken date | Target date where the batch already has a schedule | Blocked, with a hint on the batch | FAIL | Server blocks it, but the hint reads "Currently linked to this schedule." (DEF-17) |
| BAT-243 | Duplicate: past date | Target 2 Nov 2026 | Past date refused or warned | FAIL | Created, and it could be published (DEF-27) |
| BAT-244 | Delete schedule | Schedule menu, Delete, confirm | Removed with its events | PASS | |
| BAT-245 | Server validation (curl) | End before start; minutes not a multiple of 5; overlap; empty title; unknown type; missing instructor; same batch and date; empty name; bad date | 422 or 409 with a message | PASS | All nine rejected |
| BAT-246 | Stale inline error | Fix the times after "End time must be after start." | Message clears | FAIL | Still shown until the next submit (DEF-28) |
| BAT-247 | Published event detail | Click an event of a published schedule | Read-only detail | BLOCKED (no read-only view exists; the click only shows the "Read-only" toast) | |

## Workflows

### Workflow 1: create a batch, link courses, add students, tag a teacher, edit, check detail and performance

1. Batch Management, Actions, Create New Batch. Empty submit shows five inline errors. Filled `QA Batch Alpha 1128`, 5 seats, 20 Nov 2026 to 30 Jun 2027, IAT 2027, Offline, Crispr Classroom. **Created** (id 80). A scripted double fire of the button also created id 81, renamed `QA Batch Dup 1128` and used for the freeze and archive cases.
2. Kebab, Manage Courses. The picker also offers books and merchandise; linking `Demo Crispr Hoodie` **succeeded** (defect), unlinked it again through the preview dialog. Linked `Demo People Course (Demo)` and `Demo IAT 2027 - Test Series`. Row shows both badges.
3. Kebab, Add Students. Searched `(Demo)`, added Aarav Nair, Aditi Menon and Aditi Rao. Batch Students opened on "Waiting for access" with 2 waiting (Aarav already held both courses). Gave access one by one and with "Give access to all". Removed Aditi Rao through the preview ("lose 2 course enrollments"). Row shows 2 / 5.
4. Tag teacher: Anil Varghese (Demo) (instructor) and Meera Pillai (Demo) (mentor). `Inactive Mentor (Demo)` could also be saved, then removed. Row shows both avatars; the Class Teachers overview lists the batch under both.
5. Modify Batch Details: seats 1 refused ("already has 2 students"); saved name `QA Batch Alpha 1128 edited`, 6 seats, new description, conclude 15 Jul 2027.
6. Open Batch Page: header shows the edited name, 2 / 6, IAT 2027, Crispr Classroom, 20 Nov 2026 to 15 Jul 2027, both teachers; Students, Courses and Teachers tabs match; Activity lists all 19 actions.
7. View Performance: `/batch-performance?batchIds=80` shows the same 2 students, 86% score and 50% attendance as the batch page. The course view (`?courseId=30`) includes the batch. Clicking a student row opens an empty Student 360 (defect).

### Workflow 2: schedule a live class for the batch, edit, reschedule, cancel

1. Schedule Live, Webinar on YouTube Live, host Kavya Raman, Selected batches, 5 Dec 2026 10:00, 30m. Saved as **Created**, "YouTube channel is not authorised" (expected locally). A past start time was refused on create.
2. Schedule Live, Live classroom on Google Meet with a pasted Meet link, QA batch, 7 Dec 2026 15:00. Saved as **Scheduled**, LINK SET. The 150-seat warning appeared when a large batch was added.
3. Edit: there is no edit action. Only the start time (Reschedule) and the Meet link can be changed.
4. Reschedule to 6 Dec 11:30 and 7 Dec 16:00 worked. Rescheduling to 1 and 2 Nov 2026 (past) was also **accepted** (defect), then moved back.
5. Host Link & Start Secret, Replace Link, Stream Setup and Google Meet Link dialogs work. "Create New Meeting" reports success although Google Meet is not connected (defect).
6. Go Live Now made the classroom live at once (no confirmation); Attendance report showed "Nobody joined"; End Class completed it.
7. Cancel Class: "Keep Class" keeps it; confirming cancels. Cancelled the webinar and one duplicate `QA Live Planner 1128`.
8. Schedule list and calendar: the live classes do **not** appear there; the two modules are not connected.
9. Activity planner (Plan Activity on `QA Live Planner 1128`): created a poll and a two-question quiz, reloaded, deleted the poll. The quiz draft remains.

### Workflow 3: create, edit and delete a schedule entry; conflicts and validation

1. Schedules, New schedule: empty name refused; batches already scheduled that day are disabled. Created `QA Schedule 1128` on 2 Dec 2026 for the QA batch (draft).
2. Clicked the 9 AM slot: New Event. End before start and end equal to start refused inline. Classroom Lecture needs an instructor and a venue. Saved `QA Physics Lecture` 10:00 to 11:00.
3. Overlap: a second event 10:30 to 11:30 was refused ("Clashes with "QA Physics Lecture""). Saved it as a Discussion at 13:00, then edited it to `QA Discussion edited` 14:00 to 15:15 (an overlapping edit was refused too).
4. Recorded Lecture, Online Exam and Online Quiz cannot be saved: their pickers are empty (defect).
5. Recurring: `QA Weekly Doubt Session`, Mon to Fri until 16 Dec, created 10 schedules for 3 to 16 Dec but put nothing on 2 Dec (defect).
6. Publish Now, Publish schedule: PUBLISHED; slots and events refuse edits; the list shows it as published.
7. Schedule list, Edit on the 3 Dec draft: moving it onto 4 Dec was refused (batch conflict); renamed it and copied 2 events from 2 Dec.
8. Schedule list, Cancel on the 4 Dec draft: removed. Calendar, schedule menu, Delete on the 3 Dec draft: removed.
9. Duplicate to 2 Nov 2026 (past) was accepted and could be published; converted back to draft, deleted an event, dragged another, then removed the schedule.
10. Past dates: schedules accept any past date. End before start and overlaps are refused in the UI and by the API.

## Defects

### DEF-01: Major. Schedule lookups read tables that do not exist, so three event types and the Teacher filter are unusable
- Screen: `/schedules` (event drawer, Teacher filter).
- Steps: open a draft schedule, click a slot, pick Recorded Lecture, Online Exam or Online Quiz, open its picker. Separately open the Teacher filter.
- Expected: courses with modules and chapters, test-series exams, quizzes; teachers in the filter.
- Actual: every picker holds only its placeholder, and each type then fails its own rule ("Pick a course, module and chapter.", "Pick an exam from a test series.", "Pick a quiz."). The Teacher filter panel is empty.
- Evidence: `GET /api/admin/schedules/lookups` returns `instructors: []`, `test_series: []`, `quizzes: []`, `courses: []`. The tables `instructors`, `test_series`, `quizzes`, `courses` are missing from `crispr_learning`; the real ones are `instructor_portfolio`, `exam_series_config`, `exam_config`, `quiz_config`, `catalog`, `chapter_config`.
- Suspected: `crispr-api/app/Modules/Schedule/Services/ScheduleLookupService.php` lines 45, 76, 105, 118 (`Schema::hasTable(...)` returns false and each list comes back empty). The result is cached for 300 seconds.

### DEF-02: Major. A live class can be rescheduled into the past
- Screen: `/live-class-scheduler`, Reschedule.
- Steps: row menu, Reschedule, set 1 Nov 2026 09:00 (27 days ago), Reschedule.
- Expected: refused, as on create ("must be in the future").
- Actual: toast "Class Rescheduled ... now starts Nov 1, 2026 9:00 AM"; the row stays Created or Scheduled with a past time. Reproduced on a created and on a scheduled class.
- Evidence: `PATCH /api/admin/live-classes/{id}` 200.
- Suspected: `crispr-api/app/Modules/LiveClass/Support/LiveClassValidator.php` line 133, `if ($isCreate && $when->isPast())`. The date input in the dialog has no `min` either.

### DEF-03: Major. Batch Performance student rows open an empty Student 360
- Screen: `/batch-performance`, Students table.
- Steps: pick a batch, click a student row.
- Expected: that student's Student 360.
- Actual: `/student-360?id=DEMO-BATCH-001` shows "Search for a student above to see their Student 360."
- Evidence: `src/pages/BatchPerformancePage.jsx` line 318 builds the link from `s.candidateKey || s.id`; `src/pages/Student360Page.jsx` line 293 accepts only digits (`/^\d+$/`). Every student carries a non-numeric candidate key.

### DEF-04: Major. A repeating event is not added to the day it is created on
- Screen: `/schedules`, New Event with "Repeat this event".
- Steps: on a draft schedule dated Wed 2 Dec 2026 add an event, tick Repeat this event (Mon to Fri preselected, until 16 Dec), Create event.
- Expected: the event on 2 Dec and on each chosen day up to 16 Dec.
- Actual: toast "Recurring event added: 10 new schedule(s) created"; schedules for 3 to 16 Dec hold it, the 2 Dec schedule does not.
- Evidence: API list for 30 Nov to 31 Dec: 2 Dec has only the two earlier events.
- Suspected: `crispr-api/app/Modules/Schedule/Services/ScheduleRecurrenceService.php` line 64, the loop starts at `$start->copy()->addDay()`; the contract (`SCHEDULES_API_CONTRACT.md` 7.4) says "dates from S.date". `src/pages/SchedulesPage.jsx` line 523 does not add the event to the origin either.

### DEF-05: Major. Books and merchandise can be linked to a batch as a "Course"
- Screen: `/batch`, Manage Courses & Test Series.
- Steps: open the picker, choose `Demo Crispr Hoodie` (catalog type 4) or `Demo Organic Chemistry Workbook` (type 3), Link & Give Access.
- Expected: only courses (type 1) and test series (type 2) offered; the server refuses other types.
- Actual: both are listed as "Course · <code>"; linking succeeds ("Course Linked ... 0 students got access") and would enroll the batch's students.
- Evidence: activity log "Assigned Demo Crispr Hoodie"; DB `catalog` id 38 type 4.
- Suspected: `src/lib/batchesApi.js` lines 149 to 154 (no type filter, unknown types fall back to "Course"); `enroll-course-to-a-batch` does not check the catalog type.

### DEF-06: Minor. A live class cannot be edited after it is created
- Screen: `/live-class-scheduler`, row menu.
- Actual: only Reschedule (start time) and the Meet link can be changed. Title, host, audience, duration and room settings need a cancel and re-create.
- Evidence: the API supports it (`PATCH /{id}`, contract 5.4); `src/pages/LiveClassSchedulerPage.jsx` has no edit action.

### DEF-07: Minor. "Create New Meeting" reports success when Google Meet is not connected
- Screen: `/live-class-scheduler`, Google Meet Link dialog on a class that already has a link.
- Steps: Create New Meeting, Create New.
- Expected: the "Google Meet is not connected" message.
- Actual: toast "Google Meet link saved"; the link is unchanged.
- Evidence: `POST .../meet/provision?force=true` 200 with the old `meet_url`.
- Suspected: `crispr-api/app/Modules/LiveClass/Services/LiveClassMeetService.php` lines 45 to 47 return true when Meet is not configured but a link exists.

### DEF-08: Minor. Schedule Live form keeps its values after "Class created, stream not set up"
- Screen: `/live-class-scheduler`.
- Steps: create a webinar while YouTube is not authorised, reopen Schedule Live.
- Actual: the previous title, host, batches and time are still filled; pressing Schedule Class again creates a second class.
- Suspected: `src/pages/LiveClassSchedulerPage.jsx` lines 701 to 707, the form reset runs only on the success path.

### DEF-09: Minor. A student with tests but no computable score is labelled "No tests yet"
- Screens: `/batch-detail` Reports / Performance tab; `/batch-performance` Students table.
- Actual: Aditi Menon (Demo): "No tests yet" with TESTS 2, last test 11 Nov 2026; on Batch Performance "2 tests · last 11 Nov" with flag "No tests".
- Evidence: `batch-performance?batchId=80` returns `performance: null, tests: 2`; her two papers have `max: null`.
- Suspected: `src/pages/BatchDetailPage.jsx` lines 841 and 947 treat a null score as no tests.

### DEF-10: Minor. "How they answer" contradicts the Accuracy figure
- Screen: `/batch-performance?batchIds=80`.
- Actual: "Right 43 (100%), Wrong 0, Left out 0, Attempt rate 0%, Accuracy NA" over "50 questions", while the headline Accuracy is 86%.
- Evidence: API `questions: { asked: 50, correct: 43, wrong: 0, skipped: 0, attemptRate: 0, accuracy: null }`, `overall.accuracy: 86`. Seen on demo data only; the cause may lie in the seeded attempts.

### DEF-11: Minor. Archived batches stay in the Batch Performance picker, labelled "frozen"
- Screen: `/batch-performance`, Batches picker.
- Actual: `QA Batch Dup 1128` (archived, never frozen at that point) and `Demo IAT 2025 - Archived` are listed with "· frozen". The archive dialog says the batch "leaves this list and every batch picker".
- Evidence: `batch-performance/options` returns status `Inactive` for DB status 2. `src/pages/BatchPerformancePage.jsx` line 415.

### DEF-12: Minor. Add Students shows only the first 200 active students
- Screen: `/batch`, Add Students.
- Actual: "Showing 1 to 10 of 200 entries" while 344 active students exist; the others can be reached only through search.
- Evidence: `people/candidate/list?size=200&filterBy=active` meta `total: 344, totalPages: 2`. `src/lib/batchesApi.js` line 188.

### DEF-13: Minor. Escape does not close Batch Management modals
- Screen: `/batch` (create/edit, Manage Courses and the other modals).
- Actual: pressing Escape leaves the modal open; backdrop click and Cancel work. No Escape handler was found for these modals.

### DEF-14: Minor. Destructive or irreversible actions run on a single click
- Revoke on a student's course access (`/batch`, Batch Students).
- Go Live Now on a scheduled class (`/live-class-scheduler`), which opens the room to students.
- Delete on a planned activity (`/live-class-activity-planner`, `handleDeleteActivity` line 170).
- Delete in the Edit Event drawer (`/schedules`).
- Expected: a confirmation, as Freeze, Archive, Unlink, End Class and Cancel Class already have.

### DEF-15: Minor. Schedule calendar hides today on weekends
- Screen: `/schedules`.
- Steps: open the page on Saturday 28 Nov 2026.
- Actual: opens on "Work week 23–27 Nov, 2026"; today's three published schedules are not visible, and Today keeps the same range.

### DEF-16: Minor. Schedule list accepts a date range with To before From
- Screen: `/schedule-list`, Date range.
- Actual: Apply sends it; toast "Failed to load schedules: `to` must be >= `from`."; the button reads "Thu, 10 Dec 2026 – Tue, 1 Dec 2026".

### DEF-17: Minor. Edit and Duplicate schedule dialogs give no or wrong feedback
- Edit schedule (`/schedule-list`): saving with an empty name does nothing and shows no message.
- Duplicate schedule (`/schedules`): after changing the target date to a day where the batch already has a schedule, the batch still reads "Currently linked to this schedule." and stays ticked; only the server's "Batch conflict" toast tells the truth.

### DEF-18: Minor. An inactive mentor can be tagged as class teacher
- Screen: `/batch`, Class Teachers picker.
- Actual: `Inactive Mentor (Demo)` is offered and saved. The mentor's inactive status is inferred from the name; it was not checked in the database.

### DEF-19: Cosmetic. Activity planner: raw class id, dead Publish button, no edit
- Screen: `/live-class-activity-planner`.
- Actual: header reads "Pre-configure Polls and Quizzes for 01M8HHERFJN2GTBVD4NJ70KVWY"; each draft has a Publish button that is always disabled with no hint; a draft cannot be edited. With no or an unknown class the Add a New Poll and Configure a Quiz cards stay enabled.
- Suspected: `src/pages/LiveClassActivityPlannerPage.jsx` lines 236 and 219.

### DEF-20: Cosmetic. "Mean of 1 student' last five tests"
- Screen: `/batch-performance`. `src/pages/BatchPerformancePage.jsx` line 494.

### DEF-21: Cosmetic. Server validation toasts do not name the field
- "Validation failed: must be in the future" (live class create), "Could not save quiz: must be 1..120", "must be a URL ≤2048 chars".

### DEF-22: Cosmetic. Live class list: blank status and misleading times
- Row "Test 1" has status `ongoing` in the database; the Status cell is empty and no filter matches it.
- A class ended early keeps showing its future scheduled time while Completed (QA Live Classroom 1128, completed 28 Nov, shown as 7 Dec 2026 4:00 PM).
- Three old rows have been LIVE NOW since June and August 2026 with no end time; a scheduled class whose time has passed stays Scheduled.

### DEF-23: Cosmetic. Schedule list says "No events yet" for schedules that have events
- Screen: `/schedule-list`, seeded "Signage demo" rows.
- Evidence: their events have `type: "class"`, outside the seven event types, so `categorizeEvents` counts nothing (`src/pages/SchedulesListPage.jsx` line 408). Data from the signage seeder.

### DEF-24: Minor. Duplicate records are possible
- Two scripted clicks in the same tick on Create Batch and on Schedule Class each created two records (the guard is React state). A real double-click on Update Batch sent one request, so normal use looks safe; the live class form was not tried with a real double-click.
- Batch names are not unique: the server stored two batches named `QA Batch Alpha 1128`.

### DEF-25: Cosmetic. Clicking the round actions button after hovering closes the menu
- Screen: `/batch` header. Hover opens the menu; a click on the button then toggles it shut.

### DEF-26: Minor. Live classes do not appear in the schedule list or calendar
- A class created in the Live Class Scheduler is not shown on `/schedule-list` or `/schedules`; the Live Stream event type is free text with a host name and is not linked to a live class.

### DEF-27: Minor. Schedules can be created, duplicated and published on past dates
- Screen: `/schedules`. A schedule duplicated to 2 Nov 2026 was accepted and published. No warning.

### DEF-28: Cosmetic. Inline error stays after the times are fixed
- Screen: `/schedules`, New Event. "End time must be after start." stayed visible after valid times were entered, until the next submit. Seen once.

### DEF-29: Cosmetic. Unlink dialog wording contradicts itself
- Screen: `/batch`, Unlink Course with nobody affected: "No student of ... loses access ... The course is unlinked from the batch and disappears from those students' app straight away."

## Demo / mock / placeholder findings

- `src/pages/LiveClassActivityPlannerPage.jsx` line 219: Publish button hard-coded `disabled`.
- Live class data left in `live_classes` that reads like mock data: "Organic Chemistry Crash Session" (participants "342 students"), "Live Physics Doubt Clearing" ("128 students"), "Test Me", "Test 1" (status `ongoing`), "Live 1"; `createdBy` is null on all five.
- `venues` holds junk rows (`ok`, `ok`, `dgdg`) that show in the venue picker and filter.
- Host room links point at `https://rooms.crisprlearning.com/` in the local environment.
- `crispr-api/app/Modules/Schedule/Services/ScheduleLookupService.php`: the lookups are written against a schema that this database does not have (see DEF-01), so they silently return empty lists.
- Signage demo schedules use event type `class`, which the schedule screens do not know (DEF-23).
- No fake-data fallbacks were found in the seven screens: every list and figure checked came from an API call.

## Data created

Left in the local database:
- Batches: `QA Batch Alpha 1128 edited` (id 80, active, 2 students, 2 courses, 2 class teachers); `QA Batch Dup 1128` (id 81, archived).
- Batch members of id 80: Aarav Nair (Demo), Aditi Menon (Demo), with enrollments in `Demo People Course (Demo)` and `Demo IAT 2027 - Test Series`. Aditi Rao (Demo) was added and removed; her two enrollments from this batch were revoked.
- Live classes: `QA Live Webinar 1128` (cancelled), `QA Live Classroom 1128` (completed), `QA Live Planner 1128` twice (one scheduled for 8 Dec 2026 09:00 with one quiz draft `QA quiz draft 1128`, one cancelled).
- Schedules: `QA Schedule 1128` on 2 Dec 2026 (published, 2 events, QA batch). Eleven other QA schedules were soft-deleted (three through the UI, the rest through the API as cleanup); one extra event `QA quiz ev` created by curl went with them.
- No files were uploaded and no outbound message was sent.
