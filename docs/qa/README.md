# Crispr Pilot: final QA before version 1 (28 November 2026)

End-to-end testing of the admin console against the real local backend
(`crispr-api` on `127.0.0.1:3004`, database `crispr_learning`). Eight areas were
tested in parallel, each in its own browser tab, saving real records.

**Verdict: not ready to ship as it stands.** One blocker and about thirty major
defects were found. Twelve defects were fixed during this pass (listed below);
the rest need a decision or a larger change.

## Results by area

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
