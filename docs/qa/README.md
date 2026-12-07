# Crispr Pilot: final QA before version 1 (28 November 2026)

End-to-end testing of the admin console against the real local backend
(`crispr-api` on `127.0.0.1:3004`, database `crispr_learning`). Eight areas were
tested in parallel, each in its own browser tab, saving real records.

**Verdict: not ready to ship as it stands.** One blocker and about thirty major
defects were found. Twelve defects were fixed during this pass (listed below);
the rest need a decision or a larger change.

## Second re-test, 2 December 2026 (evening)

After the owner's decisions and a further round of fixes, every case still
failing in the first re-test, every defect that re-test found, and every change
built since were checked again in the browser. Each area file has a "Second
re-test, 2 December 2026" section.

**Verdict: one Major defect left.** Of 36 items, 25 pass, 1 fails, 4 are blocked
and 6 are not applicable by owner decision. Two new defects were found.

| # | Area | Checked | Pass | Fail | Blocked | N/A (owner) |
|---|------|------:|------:|------:|------:|------:|
| 1 | Batches, schedules, live classes | 5 | 4 | 0 | 1 | 0 |
| 2 | Admissions, leads, students | 3 | 2 | 0 | 0 | 1 |
| 3 | Courses and learning content | 2 | 2 | 0 | 0 | 0 |
| 4 | Assessments | 12 | 4 | 1 | 3 | 4 |
| 5 | Commerce and fees | 1 | 1 | 0 | 0 | 0 |
| 6 | Staff, access control, app shell | 7 | 6 | 0 | 0 | 1 |
| 7 | Tools | 4 | 4 | 0 | 0 | 0 |
| 8 | Support, messaging, marketing | 2 | 2 | 0 | 0 | 0 |
| | **Total** | **36** | **25** | **1** | **4** | **6** |

Blocked: the four clipboard copy buttons (BAT-143, EXM-029, 190, 213), which the
test browser cannot use. Outbound sends stay walked to their confirm step only.

### Open
- **Assessments DEF-24 (Major, new).** Edit Quiz loads every question of the
  quiz's bundles, so questions the quiz had left out come back (quiz 29: 2
  questions, editor shows 5). Saving without noticing would store them. The API
  returns the right 2; the fault is in the page. This is why EXM-138 still fails.
- **Admissions ADM-D20 (Minor, new).** Opening Review & Edit in the ID card
  generator already records a print in History, even if nothing is printed.

### Automated tests
- Every backend folder passes except ApiDocs (an endpoint's response schema is
  undocumented) and Routing (the WhatsApp bot webhook route carries none of the
  logins the test requires). Dpp (another session's work) failed once in the full
  run and passed on its own.
- Frontend unit tests: 53 of 53 pass.

## Re-test, 2 December 2026

Every case that failed or was blocked on 28 November (237) was re-run in the
browser against the current code, after the fix passes on areas 02, 03, 05, 07
and 08. Each area file has a "Re-test, 2 December 2026" section with the
case-by-case table; the 28 November tables below are kept as history.

**Verdict: much closer, not yet clean.** 191 of the 237 now pass. 20 still fail,
14 of them in two areas that had no fix pass (04 assessments, 06 staff). The
re-test found 11 new defects, one of them Major.

| # | Area | Re-run | Now pass | Still fail | Blocked | N/A (owner) |
|---|------|------:|------:|------:|------:|------:|
| 1 | Batches, schedules, live classes | 43 | 40 | 2 | 1 | 0 |
| 2 | Admissions, leads, students | 29 | 21 | 1 | 3 | 4 |
| 3 | Courses and learning content | 32 | 29 | 2 | 0 | 1 |
| 4 | Assessments | 28 | 16 | 9 | 3 | 0 |
| 5 | Commerce and fees | 21 | 18 | 0 | 2 | 1 |
| 6 | Staff, access control, app shell | 33 | 25 | 6 | 2 | 0 |
| 7 | Tools | 25 | 23 | 0 | 2 | 0 |
| 8 | Support, messaging, marketing | 26 | 19 | 0 | 6 | 1 |
| | **Total** | **237** | **191** | **20** | **19** | **7** |

"Blocked" is still the no-outbound rule (sends walked to their new confirm
step and stopped), clipboard buttons the test browser refuses, two social
channels that are not connected, and the auto-enrollment Save, held until the
four duplicate CR0004 mappings are removed.

### Still open from 28 November
- **Major**
  - Assessments DEF-03: a quiz cannot be edited, unpublished or deleted.
  - Staff STF-D01: roles can now be renamed, but not created.
- **Minor**
  - Assessments DEF-13: the exam wizard has no drafts, schedule, marking scheme or question writing, and custom quiz questions are image-only MCQ. This is a scope gap and needs an owner decision.
  - Assessments DEF-17: a test series cannot be named.
  - Staff STF-D08: the mentor and instructor forms accept a year of 1800 and phones such as "abc"; inactive mentors are not marked.
  - Courses CRS-D02 (part): a course bundle cannot be renamed, deleted or retired.
  - Courses CRS-D09 (part): the Video Content edit dialog drops changes on a backdrop click.
- **Cosmetic**
  - Batches DEF-10: three accuracy figures disagree on Batch Performance.
  - Staff STF-D17: "Delete Permission" and "1 permissions" wording.
- **Data**
  - Enrollments shows "Student #id" for enrollments whose student record is missing in the local database.

### New, found on 2 December
- **Major**
  - Tools DEF-30: clicking "Select Batches" in Create Survey ticks all 32 batches.
- **Minor**
  - Batches DEF-30: a published schedule's events cannot be viewed, only a "Read-only" toast.
  - Tools DEF-29: a survey closed on 21 May 2026 still shows "Live" with no year.
  - Staff STF-D23: the shared super admin's 30 pins are full of non-existent pages (/p-0 to /p-28) that cannot be unpinned.
  - Support SUP-D24: the Messenger batch picker does not close on Escape and covers the Subject field.
- **Cosmetic**
  - Admissions ADM-D18: the Students course count leaves out a suspended enrollment.
  - Admissions ADM-D19: the ID card dialogs still say "PDF".
  - Commerce DEF-17: a DTDC tracking error stays after switching to "Other".
  - Tools DEF-28: signage file names carry the UTC date.
  - Tools DEF-31: the Capture Locations tab title.
  - Support SUP-D23: the Open Tickets name sort.

### Automated tests, 2 December
- **Backend**, every `tests/Feature` folder run one by one, plus `tests/Unit`:
  - All pass except two folders, ApiDocs and Routing.
  - ApiDocs: at least one endpoint still has no documented response schema.
  - Routing: the WhatsApp bot webhook route carries none of the logins the test requires.
  - The two Assets tests that failed on 28 November now pass.
- **Frontend unit tests:** 53 of 53 pass.

### Checked on 2 December
- Three admission interview emails dated 1 December (`email_logs` 131 to 133, to @example.test addresses) went to the local mail sink (`MAIL_MAILER=log`, provider id "sink"). Nothing left the machine.

## Results by area (28 November)

| # | Area | File | Cases | Pass | Fail | Blocked | Not run |
|---|------|------|------:|-----:|-----:|--------:|--------:|
| 1 | Batches, schedules, live classes | [01-batches-live.md](01-batches-live.md) | 216 | 166 | 41 | 2 | 7 |
| 2 | Admissions, leads, students | [02-admissions-students.md](02-admissions-students.md) | 194 | 160 | 26 | 3 | 5 |
| 3 | Courses and learning content | [03-courses-content.md](03-courses-content.md) | 211 | 164 | 32 | 0 | 15 |
| 4 | Assessments | [04-assessments.md](04-assessments.md) | 187 | 151 | 25 | 3 | 8 |
| 5 | Commerce and fees | [05-commerce.md](05-commerce.md) | 178 | 152 | 19 | 2 | 5 |
| 6 | Staff, access control, app shell | [06-staff-access-shell.md](06-staff-access-shell.md) | 218 | 167 | 31 | 2 | 18 |
| 7 | Tools | [07-tools.md](07-tools.md) | 251 | 209 | 23 | 2 | 17 |
| 8 | Support, messaging, marketing | [08-support-messaging.md](08-support-messaging.md) | 187 | 153 | 21 | 5 | 8 |
| | **Total** | | **1,642** | **1,322** | **218** | **19** | **83** |

Each area file holds the full test cases (steps, expected, result), the workflow
walk-throughs, every defect with reproduction steps and evidence, and the QA
records left in the database. Several failed cases share one defect.

"Blocked" is almost entirely the no-outbound rule: the local backend holds a live
email token, so anything that would email, message, push or post publicly was
walked to the confirm step and stopped. Clipboard-copy buttons were also blocked
(a background browser tab has no clipboard).

## Automated tests

- Frontend unit tests (`npm run test:web`): 16 of 16 pass.
- Backend (`php artisan test`, run folder by folder): 1,460 passed and 4 failed
  before this pass's fixes. The full suite cannot run in one go: it exhausts the
  512 MB memory limit set in the test configuration.
  - Fixed here: the Locations test (it did not expect the new `centerName`,
    `deviceId` and `batches` fields).
  - Still failing: two Assets tests (depreciated current value is about Rs 27
    off the expected figure; not yet established whether the calculation or the
    test is wrong) and the route-audience test (the WhatsApp bot webhook route
    carries none of the logins the test requires of system routes).

## Fixed during this pass

Frontend (`crisprPilot`):

1. ID cards came out blank: the field mapping was built from a hard-coded
   student id of 1. It now uses the first real student. (The profile now loads;
   a card was not regenerated after the fix.)
2. Alumni and Batch Performance rows opened an empty Student 360 (they passed
   the student key; the page takes the numeric id).
3. Students list showed stale extra rows (rows were keyed by a key two students
   share).
4. Save Lead could be submitted twice; the button now disables while saving.
5. Attendance Capture Locations: adding a mapping failed with 422 (numeric
   subject id; the API takes a string).
6. Escape now closes the top-most dialog or side drawer on every screen
   (`src/lib/escapeClose.js`).
7. Header actions menu: a click after a hover-open closed the menu; a click now
   pins it open.
8. Locations: blank coordinates were saved as 0,0; contact accepted letters.
9. Support: a reply WhatsApp did not accept was shown as sent; it now says so.
10. Browser tab title read "VegaPilot React Migration".

Backend (`crispr-api`), with the affected test folders passing afterwards:

11. Practice Questions "Upload Question Bundle" created no questions
    (`answerValue` cannot be null in the live table). **This was the blocker.**
    Fixed in code; not re-run through the upload screen.
12. Quiz "unverified questions" check read the exam question table instead of
    the practice question table.
13. Exam creation accepted a question that does not exist and the same question
    twice.
14. A live class could be rescheduled into the past.

Verified in the browser after the fixes: items 2, 6, 7, 8 and 10, and that the ID
card page now loads a real student profile. Items 3, 4, 5 and 9 build cleanly but
were not re-walked.

## Open: needs a decision or a larger change

Money and messaging (highest risk):

- Invoice numbers can repeat: fee orders and installment payments use two
  counters with the same series (commerce DEF-01).
- Every invoice and receipt prints a placeholder company address; set
  `COMMERCE_COMPANY_ADDRESS` for production (commerce DEF-02).
- Messenger "Send Broadcast" has no confirmation or preview, and defaults to All
  Registered Students with Email and App Push ticked (support SUP-D03).
- Admission emails and User Accounts "Reset Password" send on one click
  (admissions ADM-D11, staff STF-D04).
- eBook PDFs are publicly readable, and still open after the book is deleted,
  unless a separate eBook storage zone is configured (courses CRS-D05).

Features that do not work or are missing:

- Schedule lookups read tables that do not exist, so Recorded Lecture, Online
  Exam and Online Quiz events cannot be created (batches DEF-01).
- A quiz cannot be edited, unpublished or deleted; quiz creation has no server
  validation (assessments DEF-01, DEF-03).
- Roles cannot be created or renamed in the console, and 31 permissions are not
  shown in the permissions grid (staff STF-D01, STF-D02).
- Two residence permissions gate nothing (staff STF-D03).
- No video can be previewed anywhere in the console (courses CRS-D06).
- Creating a bundle on a course code that already sells another silently moves
  the catalog item (courses CRS-D02).
- Web Content Manager auto-enrollment shows saved validity blank and rewrites it
  on save (support SUP-D04).
- Nothing auto-refreshes in the Support inbox, Open Tickets or the logs
  (support SUP-D02); the Refresh buttons were removed earlier the same day.
- Exam Listing has no sidebar entry (assessments DEF-04).
- A mentor session and a live class cannot be edited after creation.
- A repeating schedule event is reported as missing from its creation day
  (batches DEF-04). The code comment says the origin event already covers that
  day, so this one needs a second look before it is treated as a defect.

Patterns across areas:

- Two submits in the same instant create duplicates on several forms (batches,
  venues, assets, catalog, test series, payments). A real mouse double-click
  usually sent one request; a server-side guard is the proper fix.
- Many destructive or outbound actions run on one click with no confirmation.
- Date ranges with To before From are accepted and give an empty list or a raw
  error.

## Demo, mock and placeholder paths still in the code

Frontend:

- Class Notes takes its chapter list from the bundled `SYLLABUS_FIXED.json`, not
  the live syllabus (courses CRS-D03).
- Video Content shows generated subject and chapter names ("Module 12",
  "Computer Science") (courses CRS-D16).
- Digital Signage: two stale "mock upload" comments, three unused branch stubs
  that throw, a dead "Coming soon" card state, and an admin loop preview that
  draws only an icon and label for 7 of 11 slide types.
- "Preview is not available here yet" for every video.
- Repo-level leftovers outside the app bundle: mock and demo launch configs in
  `.claude/launch.json`, `bunny-proxy-server.js`, and the legacy `*.html` pages
  at the repo root.

Backend:

- 21 demo seeders with their reset pairs in `database/seeders`.
- Fixed OTP code (`OTP_FIXED_CODE`, `SEND_DUMMY_OTP`); the config says both are
  ignored in production.
- `BUNNY_STREAM_THUMBNAIL_VIDEO_ID` demo override (cleared locally today).
- A local, no-network mode for audio rooms when no Stream keys are set.
- One seeder defect: `AdmissionDemoSeeder` stores a fee in paise, so one order
  shows as Rs 25,00,000 and inflates local totals.

No screen was found inventing data when the API fails; the fallbacks removed on
13 November have not come back.

## State of the local database

- QA records (prefixed `QA`) were left in place in every area; each area file
  lists them. Several cannot be removed from the console (quizzes, course
  bundles, syllabuses, hostel invoices).
- Seeded demo rows are still present.
- **A real local admin account was changed by mistake** during User Accounts
  testing: the second registered user was renamed "QA User STF Edited" and given
  an extra Librarian role. Not reverted by QA; the owner is restoring it.
- A real WhatsApp bot reply ("Courses Offered") was overwritten by mistake and
  restored from a snapshot by the same agent.
- The local database holds real contacts (WhatsApp threads, broadcast campaigns
  of 1,469 to 5,876 recipients). Nothing outbound was sent.

## How to read the limits of this pass

- Super-admin only in the browser. Role enforcement was proven at the API with a
  limited QA user, not by signing in as one.
- The login page, logout and a real password change were not exercised (shared
  sign-in).
- Most interaction was scripted in a background browser tab; downloads and prints
  were confirmed by capturing the generated file or document, not the OS dialog.
- YouTube, Google Meet, WhatsApp, Meta social and Razorpay are not connected
  locally, so those integrations were not exercised end to end.
- Video and file storage were switched to a new Bunny test account the same day,
  so existing course videos do not play locally.
