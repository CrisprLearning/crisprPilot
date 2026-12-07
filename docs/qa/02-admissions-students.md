# QA: Admissions, Leads and Students

Tested on 28 Nov 2026 against the real local backend (`http://127.0.0.1:3004`, database `crispr_learning`) through the
built-in browser at `http://127.0.0.1:5173`, signed in as super admin (Amith CS).
Screens covered: `/leads-management`, `/admission-workflow`, `/candidate-profile` (Students), `/candidate-detail`,
`/student-360`, `/enrollments`, `/alumni`, `/icard-generator`.
Result counts: **PASS 160, FAIL 26, BLOCKED 3 (outbound email), NOT RUN 5** (194 cases).
17 defects: 4 Major, 8 Minor, 5 Cosmetic. No Blocker for the area as a whole, but the ID card generator prints cards
with no student data on this database (ADM-D01) and should be treated as a release blocker for that screen.
Most actions were driven with scripted clicks inside the page (the pane was backgrounded); real mouse/keyboard input was
used for the lead create form, Escape handling and the actions menu. Where a result depends on that, the Notes say so.

## Re-test, 2 December 2026

All 29 cases that failed or were blocked on 28 Nov were re-run against the current code (same local backend and database,
`http://127.0.0.1:5173`, super admin). Real key presses were used for every Escape case and a real double click for
Save Lead; the other double-submit cases used two scripted clicks in the same tick (as on 28 Nov) and were judged by the
network log. Most fixes hold: the ID card generator now fills every card, the Students list matches the API, past expiry
dates are refused by form and API, Escape closes the top-most dialog, and confirm buttons send one request. Outbound emails
now have a "Review & Send" step with recipients and subject before "Confirm & Send"; that step was reached and nothing was
sent. **Re-run 29: now PASS 21, still FAIL 1, BLOCKED 3 (outbound, confirm step verified), N/A (owner decision) 4,
not re-run 0.** Two new Cosmetic defects (ADM-D18, ADM-D19).

| Case | 28 Nov | 2 Dec | Notes |
|---|---|---|---|
| ADM-009 | FAIL | PASS | Real double click on Save Lead: one `POST /admin/leads` 201, one row (`leads.id=69` "QA Lead Delta") |
| ADM-011 | FAIL | PASS | Real Escape closes the Add New Lead modal |
| ADM-027 | FAIL | PASS | Two clicks on Mark as Converted (lead 69, ADM-DEMO-C1): one `PATCH /leads/69/status` to Converted |
| ADM-033 | FAIL | N/A (owner decision) | ADM-D10 kept as is: no delete action in the UI, by decision |
| ADM-044 | FAIL | PASS | From 10 Dec, To 01 Dec: 7 leads due 01 to 04 Dec shown, note "\"From\" is after \"To\", so the dates between the two are shown." |
| ADM-046 | FAIL | PASS | Ascending 24 May ... 26 Dec, descending 26 Dec ... 24 May; the 15 leads without a date come last both ways (UI and API) |
| ADM-067 | FAIL | PASS | Real Escape closes the timeline drawer (Adm Demo Nila Lead) |
| ADM-077 | BLOCKED (outbound) | BLOCKED (outbound) | Adm Demo Nila Lead, Interview Invite: "Review & Send" shows recipient, subject and "An email cannot be recalled once it is sent." with "Confirm & Send to 1 Student". Stopped there; no send request |
| ADM-079 | FAIL | PASS | Lead 69 added to ADM-DEMO-C1 Interest Pool (application 20), marked Pass; two clicks on Move to Shortlist: one `POST .../move-to-shortlist`, one success toast, no error |
| ADM-082 | BLOCKED (outbound) | BLOCKED (outbound) | QA Lead Alpha, Pay & Join invite: review step reached (recipient, subject, sample-link note); Back, Cancel. Nothing sent |
| ADM-095 | BLOCKED (outbound) | BLOCKED (outbound) | Adm Demo Gita Shortlisted, Welcome Email: preview no longer promises batch details "shortly"; review step reached, cancelled. Nothing sent |
| ADM-116 | FAIL | PASS | After Student, Email, Mobile, Joined x2, Student sorts and Show 50: 50 rows, same keys and order as `list?page=1&size=50&sortBy=name&order=ASC`; no duplicate-key console warning |
| ADM-119 | FAIL | PASS | Test series now counted: Aditi Menon (Demo) cell "1 Course · 1 Test Series", modal 2. A suspended enrollment still makes them differ, see ADM-D18 |
| ADM-123 | FAIL | PASS | Aditi Menon (Demo), ADM-DEMO-C1, Premium, 01 Jan 2020: date input has `min=2026-12-02`, form says "The expiry date cannot be in the past."; API answers 422 with the same message. Nothing saved |
| ADM-125 | FAIL | N/A (owner decision) | ADM-D06 accepted as is; enrollment 3315 still shows "2 Jan 2020" |
| ADM-144 | FAIL | N/A (owner decision) | ADM-D16 kept as is: students edit their own profile |
| ADM-167 | FAIL | PASS | Student 360 `?id=5378`: tile "Biology / Strong Subject", summary "Biology is the strongest section" |
| ADM-184 | FAIL | FAIL | Still 3,085 of 3,164 enrollments with no student record; Student sort starts with "Student #1", "Student #35395", "Student #0". Local data, no fix was planned |
| ADM-199 | FAIL | PASS | Aditi Rao (Demo), NEST 2025 rank 888, two clicks on Add Result: one `POST .../alumni/5280/results` 201, no error toast. Result then removed |
| ADM-203 | FAIL | PASS | Name links are `/student-360?id=<numeric id>`; Aditi Rao opens `?id=5280` with her dashboard |
| ADM-210 | FAIL | PASS | No error; `profile-from-forms?id=4832` 200; live preview shows ID 4832, name and DOB |
| ADM-213 | FAIL | PASS | Mapping dropdown lists 33 student fields (Id, Candidate Key, Name, Dob, ...) |
| ADM-214 | FAIL | PASS | Aarav Nair (Demo): card shows 5378, AARAV NAIR (DEMO), 01-01-2008 and a QR for 5378 (no photo on this demo profile) |
| ADM-217 | FAIL | PASS | Adm Demo NEET 2027 - Alpha, Generate for All (window.open stubbed): "Student ID Cards · 5 students", each card has ID, name, DOB and a QR (4832, 5592, 5587, 5589, 5590) |
| ADM-220 | FAIL | PASS | Review & Edit for Aarav Nair prefilled: ID 5378, name, DOB 01-01-2008, address, guardian phone |
| ADM-223 | FAIL | N/A (owner decision) | ADM-D07 accepted as is; new rows 1144 to 1149 still show Style "—" (`templatePath` NULL) |
| ADM-224 | FAIL | PASS | `Aarav`: 2 rows (his two prints); `zzzq`: "No printed ID cards match "zzzq"." |
| ADM-226 | FAIL | PASS | Real Escape closes the History modal |
| ADM-227 | FAIL | PASS | Toast "Opened the ID card in a new tab, ready to print." The dialogs around it still say PDF, see ADM-D19 |

### Still open

- ADM-184 (no defect id; data finding): `/enrollments` still shows "Student #<id>" for 3,085 of 3,164 enrollments whose
  student record is missing in the local database. Check against production before release.
- ADM-D14 (in part), now tracked as ADM-D19: the toast is fixed, but other wording still says PDF.

New defects found while re-testing:

**ADM-D18 (Cosmetic): Students course count leaves out suspended enrollments that the modal counts**
- Screen: `/candidate-profile`
- Steps: find Aarav Nair (Demo) (candidate 5378, who has suspended enrollment 3315); compare the Enrolled Courses cell with
  the modal opened from it.
- Expected: the same number, or the modal says which enrollments are not counted.
- Actual: cell "1 Course · 1 Test Series" (2); modal "3 TOTAL ENROLLMENTS", the third being Adm Demo NEET 2027 listed as
  INACTIVE ("2525 days expired").
- Evidence: `candidate_enrollments.id=3315` has `status=0` (suspended). A student with no suspended rows (Aditi Menon
  (Demo)) matches: 2 and 2.

**ADM-D19 (Cosmetic): ID card dialogs still promise a PDF**
- Screen: `/icard-generator`
- Steps: Actions -> Generate for Batches (or Generate for Individual); read the dialog text. Continue to Review & Edit.
- Expected: wording matching what opens (a print page from which the browser can save a PDF), as the toast now does.
- Actual: both dialogs say "A PDF with front and back on separate pages (page 1, page 2…) per student will open in a new
  tab."; the Review & Edit button reads "Confirm & Generate PDF". An HTML print page opens.
- Evidence: `src/pages/IcardGeneratorPage.jsx` lines 1064, 1122 and 1400.

Observation, not a defect of this pass: `admission_events` 77 to 79 (1 Dec 2026, by Amith CS) record interview emails
sent to omkar.lead, nila.lead and hari.invited `@example.test`, although the 1 Dec status of ADM-D11 says nothing was sent.
The addresses are test addresses; the owner may want to confirm whether a real send was attempted.

### Data created

- `leads` 69 "QA Lead Delta" (phone 9000099004): created by the double click, moved to In Progress, marked Converted
  (ADM-DEMO-C1); lead timeline events 164, 165.
- `admission_applications` 20 (lead 69, ADM-DEMO-C1, Shortlist Pool, screening Pass, no invite sent) with
  `admission_events` 80 to 82.
- `alumni_results` NEST 2025 rank 888 on Aditi Rao (Demo): added and removed (no longer in the table).
- `icard_print_audit` 1144 to 1149 (5 batch prints for Adm Demo NEET 2027 - Alpha, 1 individual print for Aarav Nair).
- No emails, messages or payments were sent or started. The enroll attempt with a past date was refused and saved nothing.


### Owner decisions and changes after the re-test (2 December 2026)

| Item | Decision | Outcome |
|---|---|---|
| ADM-184 | Leave as is | N/A (owner decision). |
| ADM-D18 | Fix | Suspended enrollments are left out of the count in both the row and the window; the window shows "+ N suspended" and lists them last with a SUSPENDED badge. |
| ADM-D19 | Fix | The ID card dialogs say a print page opens; the button reads "Confirm & Open Print Page". |

## Second re-test, 2 December 2026

Re-checked, in the built-in browser at `http://127.0.0.1:5173` as super admin with database checks, the one case still failing after the first re-test (ADM-184), the two new defects from it (ADM-D18, ADM-D19) and the owner decisions on them. Both fixes hold. ADM-184 is now N/A by owner decision. One new Minor defect turned up while walking the ID card flow: picking a student and reaching Review & Edit already logs a print in History, even when the dialog is closed without printing (ADM-D20). **Checked 3: PASS 2, still FAIL 0, BLOCKED 0, N/A (owner decision) 1.** The three outbound cases (ADM-077, ADM-082, ADM-095) stay BLOCKED by the no-send rule and were not re-run.

| Item | Before | Now | Notes |
|---|---|---|---|
| ADM-184 | FAIL | N/A (owner decision) | Owner: leave as is (local data; 3,164 enrollments, most with no student record). Not re-run. |
| ADM-D18 | Cosmetic (open) | PASS | `/candidate-profile`, typed search "Aarav Nair": row cell "1 Course · 1 Test Series", tooltip "Suspended enrollments are not counted". Real click opens "Enrolled Courses - Aarav Nair (Demo)": "2 ENROLLMENTS + 1 SUSPENDED", with Demo People Course and Demo IAT 2027 - Test Series ACTIVE, and Adm Demo NEET 2027 (enrollment 3315) listed last with a SUSPENDED badge. Counts match. |
| ADM-D19 | Cosmetic (open) | PASS | `/icard-generator`, Actions -> Generate for Batches: "Pick one or more batches. A print page opens in a new tab ... print it or save it as a PDF from the browser." Generate for Individual: same wording. Picked Aarav Nair (5378), Generate (1): Review & Edit button reads "Confirm & Open Print Page". Not confirmed. No other "PDF" promise in `src/pages/IcardGeneratorPage.jsx`. |

### Still open

**ADM-D20 (Minor, new): ID card History records a print when the student is only picked for review**
- Screen: `/icard-generator`
- Steps: Actions -> Generate for Individual; search and tick Aarav Nair (Demo); click Generate (1); on "Review & Edit — Aarav Nair (Demo)" press Escape (do not click Confirm & Open Print Page). Open Actions -> History.
- Expected: no print is recorded, since nothing was opened or printed.
- Actual: History lists "5378 Aarav Nair (Demo) INDIVIDUAL — printed on 02 Dec 2026, 02:41 am Amith CS"; `icard_print_audit.id=1150` was written.
- Evidence: Generate (1) sends `POST /api/admin/icard/generate`, which records every card it returns (`IcardAuditController::generate`, "Every card returned is recorded in the print audit"). The Review & Edit step comes after that call and can be cancelled, so the audit overstates prints. The batch path ("Generate for All") opens the print page straight away and is not affected in the same way.

### Data created (second re-test)

- `icard_print_audit` 1150 (Individual, Aarav Nair (Demo), 5378), written as a side effect of reaching Review & Edit (ADM-D20). Left in place.
- Nothing was sent, no card was printed, no other record was changed.

## Test cases

### Leads Management (`/leads-management`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| ADM-001 | Page loads | Open `/leads-management` | Title, description, 5 stat cards, filters, table, pagination; no console errors; API calls 200 | PASS | `GET /admin/leads`, `/leads/stats`, `/associates`, `/catalog/list` all 200 |
| ADM-002 | Stat cards match API | Compare cards with status filter totals | Received / In Progress / Converted / Lost equal the filtered list totals | PASS | 41 = 10 + 21 + 8 + 2 at the time of the check |
| ADM-003 | Header actions | Look at the header | Export Leads and Add New Lead buttons | PASS | Two plain buttons, no round menu on this page |
| ADM-004 | Add lead: required fields | Add New Lead, Save with empty form | Blocked, Name and Phone flagged | PASS | Browser required-field validation on both inputs |
| ADM-005 | Add lead: invalid phone (letters) | Name `QA Lead Alpha`, phone `abc`, Save | Server error shown, modal stays open | PASS | 422, toast "Save Failed: phone invalid phone" (wording, see ADM-D12) |
| ADM-006 | Add lead: short phone | Edit lead, phone `12345`, Save | Rejected | PASS | Toast "Save Failed: phone invalid" |
| ADM-007 | Add lead: invalid email | Edit lead, email `not-an-email`, Save | Blocked | PASS | Browser email validation |
| ADM-008 | Add lead: happy path | Name, phone `9000099001`, email, enquiry text, Save | Lead created, toast, top of list, stats +1 | PASS | DB `leads.id=66`, status Received, associateId 13, nextFollowUp 2026-12-01 |
| ADM-009 | Add lead: double-submit protection | Double-click Save Lead (real double click) | One lead created | FAIL | Two identical leads created (ids 65 and 66). ADM-D03 |
| ADM-010 | Add lead: Cancel | Open modal, Cancel | Modal closes, nothing saved | PASS | |
| ADM-011 | Add lead: Escape | Open modal, press Escape | Modal closes | FAIL | Stays open. ADM-D09 |
| ADM-012 | Deep link `?lead=<id>` | Open `/leads-management?lead=66` | Drawer opens for that lead, param removed from URL | PASS | |
| ADM-013 | Drawer content | Open a lead | Contact actions, status steps, next follow-up, interest, associate, mapped courses, enquiry, note box, timeline, contact preferences | PASS | `tel:`, `https://wa.me/919000099001`, `mailto:` links correct |
| ADM-014 | Note: empty note | Save Note with empty text | Inline error | PASS | "Write the note before saving." |
| ADM-015 | Note: add note with interest and follow-up | Type note, pick High, Tomorrow, Save Note | Note in timeline, interest and next follow-up updated | PASS | `POST /leads/66/followups` 200; timeline shows Note added + Interest changed |
| ADM-016 | Timeline tabs | Check All / Notes counts | Counts match entries | PASS | All (11), Notes (1) at the end |
| ADM-017 | Reassign associate | Drawer, click associate, pick Gautham Thejur | Associate changes, toast, timeline entry | PASS | DB associateId 13 -> 4; current associate marked "(Current)" in the list |
| ADM-018 | Map courses | Drawer, Select courses, tick two | Saved after a pause as one change | PASS | "Mapped to 2 courses.", one `course` timeline event |
| ADM-019 | Contact preference chip | Click first preference chip | Saved | PASS | preferredComm = "Phone Call" in DB |
| ADM-020 | Change follow-up date | Drawer, Change date to 05 Dec 2026 | Date and "In 7 days" label update, timeline entry | PASS | |
| ADM-021 | Lower interest | Interest High -> Low | Saved at once | PASS | |
| ADM-022 | Raise interest prompt | Interest Low -> High | Prompt offers a sooner follow-up date | PASS | "Update follow-up date" moved it to 29 Nov 2026; "Keep current date" not run |
| ADM-023 | Status: Received -> In Progress | Footer "Move to In Progress" | Status changes, footer shows Mark as Lost / Mark as Converted | PASS | |
| ADM-024 | Converted needs a course | Mark as Converted, confirm with no course | Error | PASS | "Select the course or program the lead bought." |
| ADM-025 | Converted dialog Cancel | Cancel the dialog | Closed, status unchanged | PASS | |
| ADM-026 | Mark as Converted | Inline status -> Converted, pick ADM-DEMO-C1, note, confirm | Converted, final (no status control), stats update | PASS | DB status Converted, convertedCourse ADM-DEMO-C1; kebab has no status action |
| ADM-027 | Converted double-submit | Click confirm twice | One request | FAIL | Two `PATCH /leads/66/status` 200 (one timeline event; server tolerated it). ADM-D08 |
| ADM-028 | Inline status moves one step | Open inline status of a Received lead | Only Received / In Progress offered | PASS | In Progress lead offers Converted / Lost |
| ADM-029 | Mark as Lost with reason | Inline status -> Lost, reason, confirm | Lost, stats update | PASS | |
| ADM-030 | Re-open lost lead | Kebab -> Re-open lead | Back to In Progress | PASS | |
| ADM-031 | Edit lead | Kebab -> Edit Lead, change name/phone/email, Save | Saved, row updated | PASS | Lead 65 renamed QA Lead Beta, phone 9000099002 |
| ADM-032 | Kebab menu contents | Open kebab on a Received lead | View Details, Edit Lead, Reassign, Move to Interest Pool, Mark as In Progress | PASS | |
| ADM-033 | Delete lead | Look for a delete action | A way to remove a mistaken lead | FAIL | No delete in the UI although `DELETE /admin/leads/{id}` exists. ADM-D10 |
| ADM-034 | Search by name | Type `QA Lead` | Matching rows only | PASS | 2 rows |
| ADM-035 | Search by phone / email | `9000000103`, `demo.eshan` | 1 row each | PASS | |
| ADM-036 | Search no match / markup | `zzzznotfound`, `<script>` | "No leads found.", nothing rendered as HTML | PASS | |
| ADM-037 | Status filter | Each of Received / In Progress / Converted / Lost | Totals equal stat cards | PASS | 10 / 21 / 8 / 2 |
| ADM-038 | Interest filter | High / Neutral / Low | Totals add up to all leads | PASS | 19 + 15 + 7 = 41; API `interest=High` total 19 |
| ADM-039 | Associate filter | Demo Associate Priya | Only her leads | PASS | 8 |
| ADM-040 | Source filter and combined filters | Walk-in, then + Received | Narrowed list | PASS | 6, then 1 |
| ADM-041 | Clear filters | Clear filters | All leads, filters reset | PASS | |
| ADM-042 | Follow-up: Today / Tomorrow / Overdue | Pick each | Matches API | PASS | 0 / 6 / 9; API `followUp=overdue` 9, `tomorrow` 6 |
| ADM-043 | Follow-up date range | 25 Nov to 27 Nov | Only leads due in the range | PASS | 6 rows, all 25 to 27 Nov |
| ADM-044 | Follow-up range inverted | From later than To | Warning or swap | FAIL | Silent "No leads found." ADM-D15 |
| ADM-045 | Sort by Age | Click Age twice | Oldest first, then newest first | PASS | 189d... / <1h... |
| ADM-046 | Sort by Next follow-up | Click header twice | Earliest date first, then latest | FAIL | Ascending lists leads with no date first. ADM-D15 |
| ADM-047 | Pagination | Page 2, 3, Previous, Next disabled on last | Correct ranges | PASS | 21 to 40, 41 to 41 |
| ADM-048 | Page size | Show 50 | All 41 rows on one page | PASS | |
| ADM-049 | Export CSV with filters | Search `Demo`, Export Leads | CSV of the filtered leads | PASS | `leads-2026-11-28.csv`, header + 35 rows, toast "35 leads exported." No email column |
| ADM-050 | Bulk select all / clear | Tick header checkbox, Clear selection | Bulk bar shows count; clears | PASS | "41 leads selected" at page size 50 |
| ADM-051 | Bulk Move to Interest Pool | Tick 2 leads (one already in the pool), move to ADM-DEMO-C1 | One added, one skipped with reason | PASS | "1 lead moved..." + "Adm Demo Omkar Lead is already in the Interest Pool." |
| ADM-052 | Move to Interest Pool from drawer | Drawer link, pick course, note, confirm | Chip "In Admission: ... Interest Pool (stage 1 of 3)" | PASS | Course list shows pool counts; with no course picked nothing is sent |
| ADM-053 | Admission chip link | Chip in row / drawer | Links to `/admission-workflow?courseId=40&pool=<pool>` | PASS | |
| ADM-054 | Drawer Escape / close | Press Escape with drawer open | Drawer closes | PASS | Real key press |
| ADM-055 | Empty state | Filter to nothing | "No leads found." | PASS | |
| ADM-056 | Loading state | Reload | Skeleton rows while loading | NOT RUN (backgrounded pane, loads too fast to observe) | |

### Admission Workflow (`/admission-workflow`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| ADM-060 | Page loads | Open the page | First invite-only course selected, 3 pool tabs with counts, course facts, table | PASS | ADM-DEMO-C1; "Join upon invite only", "Screening: Interview", "Invite valid 7 days" |
| ADM-061 | Header action | Look at header | Course Setup button (single action, plain button) | PASS | |
| ADM-062 | Deep link | `?courseId=40&pool=shortlist` | Shortlist tab active | PASS | |
| ADM-063 | Unknown course id | `?courseId=99999` | Falls back to a valid course | PASS | Shows ADM-DEMO-C1 |
| ADM-064 | Switch course | Pick DEMOPPL1 | Counts 0/0/0, empty state for the pool | PASS | Options show student count and screening type |
| ADM-065 | Search | Mobile, email, no match | Filtered rows; "No Students Found" with a clear link | PASS | |
| ADM-066 | Timeline drawer | Click a student name | Where they stand + events | PASS | Shows "Added to Interest Pool" with my note |
| ADM-067 | Timeline drawer Escape | Press Escape | Drawer closes | FAIL | Stays open. ADM-D09 |
| ADM-068 | Kebab rules: failed screening | Open kebab of a Fail row | Move to Shortlist disabled | PASS | |
| ADM-069 | Kebab rules: no email | Open kebab of the "No email" row | Send Email disabled | PASS | |
| ADM-070 | Screening result: Pass | Screening Result -> Pass -> Save | Pill PASS, toast | PASS | "1 student marked Pass" |
| ADM-071 | Screening: reject needs a reason | Fail + "Also mark as Rejected", no reason | Save disabled | PASS | |
| ADM-072 | Screening: reject | Add reason, Save | Rejected pill with reason tooltip; Send Email and Move to Shortlist disabled | PASS | DB `admission_events` type `rejected` with the reason; `rejectReason` stored on the application |
| ADM-073 | Interview email: required fields | Send Email, Preview with empty form | Field errors | PASS | Date, time, venue "is required." |
| ADM-074 | Interview email: preview | Fill fields, Preview | Subject and body preview, nothing sent | PASS | `POST /applications/email-preview`; no `send-email` request |
| ADM-075 | Exam email: link validation | Exam template, link `notaurl`, Preview | Error | PASS | "The link must start with http:// or https://." |
| ADM-076 | Exam email: preview | Valid link, Preview | Preview shown | PASS | |
| ADM-077 | Send screening email | Click "Send to 1 Student" | Email sent, timeline entry | BLOCKED (outbound) | Not clicked. Note there is no confirm step. ADM-D11 |
| ADM-078 | Move to Shortlist | Kebab -> Move to Shortlist, note, confirm | Row leaves Interest; counts 9/3 -> 8/4 | PASS | DB pool shortlist, event `moved` |
| ADM-079 | Move to Shortlist double-submit | Click confirm twice | One request | FAIL | Second request answered "Already in the Shortlist Pool." as an error toast. ADM-D08 |
| ADM-080 | Shortlist columns | Open Shortlist tab | Screening type, result, invite status, moved on | PASS | New row: PASS, NOT SENT |
| ADM-081 | Invite email preview | Send Invite Email -> Preview | Pay & Join preview with placeholder link and expiry | PASS | Link `.../cart?addItem=ADM-DEMO-C1&invite=your-personal-invite`; valid until 05 Dec |
| ADM-082 | Send invite email | Click Send | Invite sent, status Sent | BLOCKED (outbound) | Not clicked |
| ADM-083 | Move Back needs a reason | Move Back to Interest with no reason | Button disabled | PASS | |
| ADM-084 | Move Back to Interest | Reason, confirm | Back in Interest, screening Pending, counts update | PASS | Counts 9/3; event `moved_back` |
| ADM-085 | Remove from Pool | Kebab -> Remove from Pool, reason, confirm | Row gone, count -1, lead stays in Leads | PASS | Application 18 status `removed` |
| ADM-086 | Shortlist -> Selection | Look for a manual move | None (payment only) | PASS | No such action, as the contract says. Paying through the invite: NOT RUN (online payment) |
| ADM-087 | Bulk bar (Interest) | Select all | Send Email, Screening Result, Move to Shortlist, Remove, Clear selection | PASS | "7 students selected" |
| ADM-088 | Bulk email recipients | Bulk Send Email | States who is left out | PASS | "To 4 students... 3 left out (no email address or rejected)" |
| ADM-089 | Bulk Move to Shortlist dialog | Open, Cancel | Dialog names the count; Cancel closes | PASS | Not confirmed (would move demo rows that failed screening) |
| ADM-090 | Selection columns and hint | Open Selection tab | Order link, Paid, amount, paid on, batch; hint "N of 5 still need a batch" | PASS | Order links go to `/payments?order=<id>` (target screen not in this area) |
| ADM-091 | Add to Batch: full batch | Add to Batch on a student | Full batch cannot be chosen | PASS | "One Seat" batch shows Full and is disabled |
| ADM-092 | Add to Batch | Pick Alpha (3 of 5 seats), Add Student | Batch pill, hint 0 of 5, timeline entry | PASS | DB `candidate_batch_mapping` id 563 (batch 49, candidate 5592) |
| ADM-093 | Kebab after batch | Open kebab of a batched student | No Add to Batch; Resend/Send Welcome Email | PASS | |
| ADM-094 | Welcome email preview | Send Welcome Email -> Preview | Preview shown | PASS | Text says batch details will follow even when a batch is assigned. ADM-D17 |
| ADM-095 | Send welcome email | Click Send | Sent | BLOCKED (outbound) | Not clicked |
| ADM-096 | Course Setup drawer | Open Course Setup | All catalog courses with flow switch, screening, invite days, Save | PASS | Inactive catalog courses labelled |
| ADM-097 | Setup: invite days out of range | Enter 0 and 91 | Not saved | PASS | No request sent for 0 or 91; API itself answers 422 "An invite can be valid for 1 to 90 days." |
| ADM-098 | Setup: save invite days | 8, Save; then 7, Save | Saved; facts strip updates | PASS | Two `PUT /courses/40` 200; left at 7 |
| ADM-099 | Setup: search | Type `QACRS` | One course | PASS | |
| ADM-100 | Setup: switch Admission Flow on/off | Toggle a course | Course gains/loses pools | NOT RUN (would change checkout rules of a course other agents use) | |
| ADM-101 | View Lead link | Kebab -> View Lead | `/leads-management?lead=<id>` | PASS | Href checked; target behaviour covered by ADM-012 |
| ADM-102 | Counts on Leads | After moves, open Leads | Chip shows the current pool | PASS | QA Lead Alpha chip links to `pool=shortlist` |

### Students (`/candidate-profile`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| ADM-110 | Page loads | Open the page | 4 count cards, search, status filter, table, pagination | PASS | 348 / 344 / 60 / 4, same as `GET /admin/people/candidate/counts` |
| ADM-111 | Header actions | Look at header | Actions menu or button | PASS | None on this page (no add or export) |
| ADM-112 | Search name / mobile / email | `Aarav Nair`, `7000900001`, `demo.batch01` | Matching rows | PASS | Mobile search is a prefix match (2 rows) |
| ADM-113 | Search no match | `zzzzqq` | Empty state | PASS | "No Students Found" |
| ADM-114 | Status filter | Active, Inactive / Blocked, Offline, Online | Totals consistent | PASS | 344, 4, 56, 292 (56 + 292 = 348) |
| ADM-115 | Sort columns | Click Student, Email, Mobile, Joined | Server-side sort | PASS | API order correct |
| ADM-116 | Rows match API after sort / page-size change | Sort a few times, Show 50 | Exactly the API rows | FAIL | 52 rows on a 50 page; two stale rows stay on top through every sort and page. ADM-D02 |
| ADM-117 | Pagination | 2, Next | Correct ranges | PASS | |
| ADM-118 | Enrolled courses modal | Click the courses cell | Modal lists enrollments with expiry and status | PASS | |
| ADM-119 | Courses count vs modal | Compare cell with modal | Same number | FAIL | Cell "1 Course", modal "2 Total enrollments" (test series not counted). ADM-D13 |
| ADM-120 | Enroll: course search | Enroll Course, search `Adm Demo`, `zzzqq` | Filtered list; no-match text | PASS | Already enrolled courses are left out |
| ADM-121 | Enroll: required fields | Enroll with nothing chosen | Field errors | PASS | Access level, prep journey type, year |
| ADM-122 | Enroll: Premium needs expiry | Premium, no date | Error | PASS | "Premium access needs an expiry date." |
| ADM-123 | Enroll: past expiry date | Premium, Active Till 2020-01-01, IAT, 2027 | Rejected | FAIL | Saved; enrollment is born expired. ADM-D05 |
| ADM-124 | Enroll: happy path saved | As above | Enrollment row created, count cards +1 | PASS | DB `candidate_enrollments.id=3315` (candidate 5378, catalog 40, accessLevel 2) |
| ADM-125 | Expiry date shown as entered | Enter 01 Jan 2020 | Shows 1 Jan 2020 | FAIL | Shows 2 Jan 2020 everywhere. ADM-D06 |
| ADM-126 | Enroll: prep year below 2000 | Year 1999 | Error | NOT RUN (only the expiry error was captured in that attempt) | |
| ADM-127 | View Profile | Kebab -> View Profile, or click the name | Student detail opens in a new tab | PASS | `window.open('/candidate-detail')` with the student handed over in `localStorage.selectedStudent`; the detail page then puts `?id=` in the URL |
| ADM-128 | Blacklist: confirm dialog | Kebab -> Blacklist Profile | Confirm dialog explains the effect | PASS | |
| ADM-129 | Blacklist | Confirm | Status BLOCKED, Active count -1 | PASS | `POST /candidate/5378/blacklist` 200 |
| ADM-130 | Remove from blacklist | Kebab -> Remove from Blacklist, confirm | Status ACTIVE, count back | PASS | Left active |
| ADM-131 | Loading / error state | Kill API | Error panel with retry | NOT RUN (cannot stop the shared backend) | |

### Student Detail (`/candidate-detail`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| ADM-140 | Loads by id | `/candidate-detail?id=5378` | Header, 4 stat tiles, 6 tabs | PASS | All `student-view/*` calls 200 |
| ADM-141 | Unknown id | `?id=99999999` | Error with Retry | PASS | "Candidate not found" |
| ADM-142 | No id | Open with no id and no stored student | Message | PASS | "No student selected. Open a student from the Students list." |
| ADM-143 | Profile tab | Read sections | Personal, contact, education, parent info from the API | PASS | |
| ADM-144 | Edit profile fields | Look for an edit control | Fields can be edited | FAIL | Profile is read-only; only online/offline, parent links and mentor can be changed. ADM-D16 |
| ADM-145 | Enrolled Courses tab vs Students modal | Compare | Same enrollments | PASS | 3 rows both places after the enroll |
| ADM-146 | Enrolled Courses vs `/enrollments` | Compare with search `Aarav Nair` there | Same rows | PASS | 3 rows; after suspending one, the detail tab shows 2 |
| ADM-147 | Performance tab | Open | Course progress, exam results, progress reports | PASS | Demo Grand Mock 1, 92% |
| ADM-148 | Feedbacks tab | Open | List or empty text | PASS | Empty text shown |
| ADM-149 | Activity tab | Open | Latest events incl. my enrollment | PASS | "Enrolled in a course: Adm Demo NEET 2027" |
| ADM-150 | Mentor: search and assign | Mentor tab, Assign Mentor, search `Priya`, Assign | Mentor card, toast | PASS | Priya Menon (Demo) |
| ADM-151 | Mentor: remove | Remove Mentor, confirm | No mentor; appears under Previous mentors | PASS | |
| ADM-152 | Mark as Online / Offline | Toggle, confirm, toggle back | Badge and toast change | PASS | Left as Offline student |
| ADM-153 | Link parent: min characters | Type 2 characters | Hint, no search | PASS | "Type at least 3 characters..." |
| ADM-154 | Link parent: search and link | Search `Parent of Arjun`, Link | Chip appears, toast | PASS | |
| ADM-155 | Parent profile and unlink | Click chip, Unlink, confirm | Link removed | PASS | Confirm dialog shown first |
| ADM-156 | Back | Click Back | Students list | PASS | |

### Student 360 (`/student-360`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| ADM-160 | Empty state | Open with no id | Prompt to search | PASS | |
| ADM-161 | Search | Type `Aarav Nair` | Result with View | PASS | No-match text for `zzzqq` |
| ADM-162 | Open a student | Pick the result | `?id=5378`, full dashboard | PASS | profile, student-360, courses calls 200 |
| ADM-163 | Courses match | Compare with detail screen | Same 3 courses | PASS | |
| ADM-164 | Export report | Click Export report | Print dialog | PASS | Calls `window.print()` (stubbed to confirm) |
| ADM-165 | Unknown numeric id | `?id=99999999` | Error with Retry | PASS | "Student not found" |
| ADM-166 | Non-numeric id | `?id=abc` | Error or empty prompt | PASS | Shows the search prompt |
| ADM-167 | Strong subject tile | Compare tile with summary line | Agree | FAIL | Tile "Strong Subject: —", summary says "Biology is the strongest section." ADM-D17 |
| ADM-168 | Link parent from 360 | Click Link parent account | Same dialog as detail | NOT RUN (same component, covered by ADM-153 to ADM-155) | |

### Enrollments (`/enrollments`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| ADM-170 | Page loads | Open | Header with Export, filters, table, pagination | PASS | 3,150 entries, 158 pages |
| ADM-171 | Search | Name, mobile, id `5378`, email, no match | Rows / empty state with Clear filters | PASS | 3 rows for each of the first four |
| ADM-172 | Access filter | Free, Premium, All | Totals add up | PASS | 2,636 + 514 = 3,150 |
| ADM-173 | Status filter | Active, Expired, Suspended | Totals add up | PASS | 413 + 2,725 + 12 = 3,150 |
| ADM-174 | Course filter | Tick ADM-DEMO-C1 | Only that course | PASS | 2 rows |
| ADM-175 | Expiry range | 2027-01-01 to 2027-12-31 with the course filter | Rows expiring in range | PASS | 1 row (27 Nov 2027) |
| ADM-176 | Clear | Click Clear | All filters reset | PASS | |
| ADM-177 | Sort | Student, Course, Enrolled, Expires | Sorted server-side | PASS | Student ascending starts with "Student #1" rows, see findings |
| ADM-178 | Pagination | 2, last (158), 1 | Ranges correct, Next disabled on last | PASS | |
| ADM-179 | Export | Search `Aarav Nair`, Export | CSV of the filtered rows | PASS | `enrollments.csv`, 3 rows, toast "Export ready 3 enrollments matching the filters." |
| ADM-180 | Suspend: cancel | Suspend, Cancel | Nothing changes | PASS | |
| ADM-181 | Suspend | Suspend, confirm | Status Suspended, button Restore | PASS | DB enrollment 3315 status 0 |
| ADM-182 | Suspended enrollment elsewhere | Open student detail | Course no longer listed | PASS | 2 courses |
| ADM-183 | Restore | Restore, confirm | Status back (Expired here), button Suspend | PASS | Dialog states the expiry kept |
| ADM-184 | Student names | Scan list | Every row names a student | FAIL | 3,085 of 3,150 rows have no student record and show "Student #<id>" (local data; see findings) |

### Alumni (`/alumni`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| ADM-190 | Page loads | Open | Description, search, filter, table | PASS | 2 alumni; `GET /candidate/alumni` and `/result-filters` 200 |
| ADM-191 | Mark a student as alumni | Look for the action | A way to mark | PASS | By design the list is derived (had a paid course, none current); no manual mark. Reported under findings |
| ADM-192 | Search | `Aditi`, `zzzq` | 1 row; "No Alumni Found" | PASS | |
| ADM-193 | Result filter | All Rank Holders, IAT 2026, All Alumni | Filtered | PASS | Both alumni had a result at that moment (2 of 2) |
| ADM-194 | Sort | Student, Joined | Order flips | PASS | |
| ADM-195 | Add result: required fields | Add result, submit empty | 3 field errors | PASS | |
| ADM-196 | Add result: bad rank | Rank 0, -5, 1.5, 99999999 | Not saved | PASS | Message captured for 0: "Enter a rank as a whole number, like 393." None of the four was saved |
| ADM-197 | Add result | IAT, 2026, 777 | Listed in the modal and the row | PASS | DB `alumni_results.id=2` |
| ADM-198 | Add result: duplicate exam and year | Add IAT 2026 again | Server error shown | PASS | "This student already has a result for that exam and year." |
| ADM-199 | Add result double-submit | Click Add Result twice | One request | FAIL | Second request fired and raised the duplicate error toast. ADM-D08 |
| ADM-200 | Edit rank | Edit, 555, Save Rank | Rank updated | PASS | DB examRank 555 |
| ADM-201 | Remove: cancel | Remove, Cancel | Kept | PASS | |
| ADM-202 | Remove | Remove, confirm | Removed; row shows "+ Add result" | PASS | DB row `deleted=1` |
| ADM-203 | Name link | Click the student name | Student 360 for that student | FAIL | Opens `/student-360?id=DEMO-COMMERCE-001`, which shows the empty search prompt. ADM-D04 |

### ID Card Generator (`/icard-generator`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| ADM-210 | Page loads | Open | Template picker, mapping, live preview, no errors | FAIL | `GET /candidate/profile-from-forms?id=1` 404; "Couldn't load the candidate schema: Candidate not found." ADM-D01 |
| ADM-211 | Actions menu | Hover / click the round button | Menu with Generate for Batches, Generate for Individual, History | PASS | Opens on hover (real hover); a click then closes it |
| ADM-212 | Template picker | Open dropdown, pick Style 2 | Preview switches | PASS | Two templates (Style 1, Style 2) |
| ADM-213 | Placeholder mapping options | Open a mapping dropdown | Student fields listed | FAIL | No options, in the page and in Review & Edit. ADM-D01 |
| ADM-214 | Preview for a Student | Pick Aarav Nair (Demo) | Card shows his name, ID, DOB, QR | FAIL | Label changes to his name but the card stays blank. ADM-D01 |
| ADM-215 | Generate for Batches: nothing picked | Open dialog | Generate disabled | PASS | "0 batch(es) selected" |
| ADM-216 | Generate for Batches: search | `Adm Demo` | 2 batches | PASS | |
| ADM-217 | Generate for a demo batch | Tick Adm Demo NEET 2027 - Alpha, Generate for All | Print document with one filled card per student | FAIL | Document opens with 4 students, front and back pages, but name, ID, DOB, photo and QR are empty. ADM-D01 |
| ADM-218 | Batch document structure | Inspect the produced HTML | Title, per-student front/back pages, print toolbar | PASS | 56,773 characters, "Student ID Cards · 4 students", "Save as PDF / Print" bar, auto-print script. Captured by stubbing `window.open`; the browser print dialog itself was not driven |
| ADM-219 | Generate for Individual: pick | Search, tick 1 student | "Generate (1)" enabled | PASS | |
| ADM-220 | Review & Edit prefill | Continue for one student | Fields prefilled from the profile | FAIL | Student ID, name, DOB empty for a student whose profile has them. ADM-D01 |
| ADM-221 | Review & Edit: typed values | Type name and DOB, Confirm & Generate PDF | Card shows typed values | PASS | Live preview and produced document show "QA Typed Name", "01-01-2008" |
| ADM-222 | History list | Actions -> History | Rows for the prints just made | PASS | 5 new rows (4 batch + 1 individual); DB `icard_print_audit` ids 1127 to 1131 |
| ADM-223 | History: Style column | Read new rows | Style name | FAIL | "—"; `templatePath` is NULL for the new rows. ADM-D07 |
| ADM-224 | History: search | `Aarav`, `zzzq` | 1 row; no-match text | FAIL | No-match text reads "No ID cards have been printed yet." ADM-D14 |
| ADM-225 | History: pagination | 2, Previous | Ranges correct | PASS | 1,131 entries |
| ADM-226 | History: Escape | Press Escape | Closes | FAIL | Stays open; the X closes it. ADM-D09 |
| ADM-227 | Toast wording | Generate | Says what was opened | FAIL | "Opened N ID cards as a PDF in a new tab" but a print page (HTML) is opened. ADM-D14 |

## Workflows

### 1. Lead to student

1. Add New Lead "QA Lead Alpha" (9000099001, email, enquiry text). Saved, shown first, Total 39 -> 41 because the double click
   created two leads (ids 65, 66).
2. Opened lead 66 by `?lead=66`. Added a note with interest High and follow-up Tomorrow: timeline shows the note and the
   interest change, next follow-up 29 Nov.
3. Reassigned from Demo Associate Priya to Gautham Thejur: toast, timeline "Associate changed".
4. Mapped two courses, set a contact preference, moved the follow-up date, lowered then raised the interest (prompt offered
   the sooner date and applied it).
5. Move to In Progress from the drawer footer; step indicator and footer buttons changed.
6. Move to Interest Pool (ADM-DEMO-C1) from the drawer: admission chip appeared in the drawer and the row.
7. Renamed the duplicate (65) to "QA Lead Beta" through Edit Lead; moved it Received -> In Progress -> Lost (with reason) ->
   Re-open (back to In Progress). Stat cards followed each change.
8. Marked lead 66 Converted with course ADM-DEMO-C1 and a note. Status became final: no status control, kebab has no status
   action, drawer shows "Bought Adm Demo NEET 2027".
9. Filters, follow-up windows, sorting, pagination, CSV export and bulk selection checked (cases ADM-034 to ADM-051).
10. Observation: converting a lead does not create a student or an enrollment; a lead becomes a student only by registering
    and paying (or by an admin enrolling an existing student).

### 2. Admission workflow

1. Opened `/admission-workflow`; ADM-DEMO-C1 selected. Counts Interest 9, Shortlist 3, Selection 5 (both QA leads in Interest).
2. QA Lead Alpha: Screening Result -> Pass. Send Email: validated required fields, previewed the interview and exam emails.
   Stopped before Send (BLOCKED, outbound).
3. QA Lead Beta: Screening Result -> Fail + Rejected with a reason. Its Send Email and Move to Shortlist became disabled.
4. QA Lead Alpha -> Move to Shortlist with a note: counts 8 / 4 / 5.
5. Shortlist: previewed the Pay & Join invite. Stopped before Send (BLOCKED, outbound).
6. Move Back to Interest (reason required): counts 9 / 3 / 5, screening reset to Pending.
7. Removed QA Lead Beta from the pool: counts 8 / 3 / 5. Moved QA Lead Alpha to Shortlist again: 7 / 4 / 5.
8. Selection: the screen offers no manual move from Shortlist (payment only). Added demo student "Adm Demo Gita Shortlisted"
   to batch "Adm Demo NEET 2027 - Alpha": pill changed, hint "0 of 5 still need a batch", timeline "Added to batch". The full
   "One Seat" batch could not be chosen. Previewed the welcome email; not sent (BLOCKED, outbound).
9. Course Setup: invite validity 7 -> 8 -> 7 saved; 0 and 91 not accepted.
10. Back on Leads the chip for QA Lead Alpha points at the Shortlist Pool.

### 3. Student record

1. Students list: searched "Aarav Nair", opened the enrolled-courses modal (2 enrollments).
2. Enroll Course -> ADM-DEMO-C1, Premium, Active Till 2020-01-01, IAT 2027: saved (should have been refused, ADM-D05), modal
   shows 3 enrollments, "Total Enrollments" 60 -> 61.
3. View Profile opens `/candidate-detail`; Enrolled Courses tab shows the same 3 courses, Activity shows the new enrollment.
4. Profile fields cannot be edited (no edit control). Changed what the screen allows: assigned and removed a mentor, toggled
   Online/Offline and back, linked and unlinked a demo parent account.
5. Student 360 for the same student shows the same 3 courses.
6. `/enrollments` search "Aarav Nair": the same 3 rows. Suspended the ADM-DEMO-C1 row; the detail screen then showed 2
   courses and the Students count went back to 60. Restore and Suspend both work; the row is left Suspended.
7. Blacklist and Remove from Blacklist on the same student: status and Active count followed; left active.

### 4. Alumni

1. The list is derived: there is no "mark as alumni" action. Two alumni were listed (one demo, one real).
2. On "Aditi Rao (Demo)": added a result (IAT 2026, rank 777), changed the rank to 555, removed it. The row followed each step.
3. Filters (All Rank Holders, IAT 2026), search and sort work.
4. The student name link is broken (ADM-D04).

### 5. ID cards

1. Page opens with the error "Couldn't load the candidate schema: Candidate not found."
2. Switched template Style 1 -> Style 2; preview switched.
3. Generate for Batches -> Adm Demo NEET 2027 - Alpha -> Generate for All: a print document for 4 students opened, but every
   card has only the template defaults (address line, guardian phone); name, ID, DOB, photo and QR are empty.
4. Generate for Individual -> Aarav Nair (Demo): Review & Edit opened with the student fields empty; typed a name and DOB by
   hand and generated: the document carries the typed values.
5. History lists the 5 prints with student, type (batch name or Individual), date and admin; Style is "—".
6. The produced document was captured by replacing `window.open`; saving it as a PDF through the browser print dialog was
   not driven.

## Defects

### Status on 1 December 2026

| Defect | Outcome |
|---|---|
| ADM-D01 | Fixed. The mapping is built from the first real student; the live preview shows a real ID, name and date of birth. A print run was not regenerated. |
| ADM-D02 | Fixed (rows keyed by the numeric student id). The two students sharing one key are still in the data. |
| ADM-D03 | Fixed. Save Lead sends one request for two clicks in the same instant (checked in the browser), and the admin API replays a repeated write instead of running it twice. |
| ADM-D04 | Fixed, also on Batch Performance. |
| ADM-D05 | Fixed. A past expiry date is refused by the form and by the API; an enrollment that has already lapsed can still have its other details changed. |
| ADM-D06 | Accepted as is. |
| ADM-D07 | Accepted as is. |
| ADM-D08 | Fixed. Mark as Converted, the Admission Workflow actions and Add Result ignore a second click; the API replays a repeat. |
| ADM-D09 | Fixed. Escape closes the top-most dialog or drawer on every screen. |
| ADM-D10 | Kept as is. |
| ADM-D11 | Fixed. "Review & Send" shows the recipients and the final email; only "Confirm & Send" sends. The email is always the saved template with its fields filled in. Checked up to the confirm step; nothing was sent. |
| ADM-D12 | Fixed. The lead form checks the number before saving and says what is accepted. |
| ADM-D13 | Fixed. The cell reads, for example, "1 Course · 1 Test Series". |
| ADM-D14 | Fixed (both wordings). |
| ADM-D15 | Fixed. Leads with no follow-up date come last in both directions; a back-to-front range is read the right way round, with a note. |
| ADM-D16 | Kept as is: students edit their own profile. |
| ADM-D17 | Fixed. The Strong Subject tile falls back to the best section of the recent tests. The welcome email no longer promises batch details "shortly" (migration `2026_12_08_100002_reword_admission_welcome_email`). |

Added on this pass: lead "QA Lead Gamma" (phone 9000099003).

### ADM-D01 (Major): ID cards are generated without any student data
- Screen: `/icard-generator`
- Steps: open the page; note the red text under the mapping; Actions -> Generate for Batches -> tick "Adm Demo NEET 2027 -
  Alpha" -> Generate for All.
- Expected: each card carries the student's name, ID, DOB, photo and QR.
- Actual: 4 cards open with only the template defaults. The same in Preview for a Student and in Review & Edit (fields empty,
  mapping dropdowns have no options).
- Evidence: `GET /api/admin/people/candidate/profile-from-forms?id=1` -> 404 "Candidate not found"; page text "Couldn't load
  the candidate schema: Candidate not found. Dropdown options will appear once a sample profile loads."; produced document
  text "STUDENT ID CARD STUDENTPHOTO D.O.B : ADDRESS : Crispr Learning Private Limited GUARDIAN : +91 9809677798"; QR `<img src="">`.
- Suspected cause: `src/pages/IcardGeneratorPage.jsx:202` `const SAMPLE_PROFILE_ID = 1;` (used at line 281). The placeholder
  mapping is built from that one profile; candidate id 1 does not exist in this database, so the mapping stays empty and
  nothing is filled. Inferred from the code, not proven by a fix.

### ADM-D02 (Major): Students list shows stale extra rows
- Screen: `/candidate-profile`
- Steps: open the list, click the Student header, then Email, Mobile, Joined (twice), Student; set Show 50.
- Expected: exactly the rows the API returns.
- Actual: 52 rows on a 50-row page. "Aswitha C K" and "Ardra M V" stay as the first two rows through every later sort and
  page, and appear twice.
- Evidence: console "Encountered two children with the same key, 7b3cce82-0e1c-4a4b-82d9-2c1fb530642d"; DB
  `registered_candidates` ids 2 and 5021 share that `candidateKey`; API `list?page=1&size=50&sortBy=name&order=ASC` returns 50
  rows starting with A.K.Sivananth.
- Suspected cause: `src/pages/StudentManagementPage.jsx:25` (`id: candidate.candidateKey || candidate.id`) used as the row key
  at line 524. The duplicate key itself is a data fault that also needs cleaning.

### ADM-D03 (Major): Double click on Save Lead creates two leads
- Screen: `/leads-management`, Add New Lead
- Steps: fill name and phone, double-click Save Lead.
- Expected: one lead.
- Actual: two identical leads; Total Leads rose by 2.
- Evidence: DB `leads` ids 65 and 66, same name, phone 9000099001 and `createdAt` 1795883991.
- Suspected cause: the submit button at `src/pages/LeadsManagementPage.jsx` (about line 1602) is not disabled while
  `isSaving`; `handleSaveLead` (line 431) has no in-flight guard; the API accepts a second lead with the same phone.

### ADM-D04 (Major): Alumni name link opens an empty Student 360
- Screen: `/alumni`
- Steps: click a student name.
- Expected: that student's Student 360.
- Actual: `/student-360?id=DEMO-COMMERCE-001` shows "Search for a student above to see their Student 360." No API call is made.
- Suspected cause: `src/pages/AlumniPage.jsx:454` passes the candidate key; `src/pages/Student360Page.jsx:293` accepts only a
  numeric id. `BatchPerformancePage.jsx:318` builds the same kind of link (not tested, outside this area).

### ADM-D05 (Minor): Enrollment accepts an expiry date in the past
- Screen: `/candidate-profile`, Enroll Course
- Steps: Premium, Active Till 2020-01-01, IAT, 2027, Enroll.
- Expected: refused.
- Actual: "Enrollment Successful ... upto 01-01-2020"; the row is Expired at once ("2522 days expired").
- Evidence: `candidate_enrollments.id=3315`, `expiry=1577923199`.

### ADM-D06 (Minor): Expiry date shows one day later than entered
- Screens: Students modal, Student Detail, Enrollments, enrollments CSV
- Steps: enroll with Active Till 01 Jan 2020.
- Expected: 1 Jan 2020.
- Actual: "2 Jan 2020" on all three screens and `2020-01-02` in the CSV; the success toast says 01-01-2020.
- Evidence: stored `expiry=1577923199` = 2020-01-01 23:59:59 UTC = 02 Jan 05:29 IST.

### ADM-D07 (Minor): ID card History has no Style for new prints
- Screen: `/icard-generator`, History
- Actual: Style column "—" for today's rows; older rows show "Student ID Card - Style 1".
- Evidence: `icard_print_audit` ids 1130, 1131 have `templatePath = NULL`.
- Suspected cause: `src/lib/icardApi.js:35` `generateIcards` sends no `templatePath`, while the server writes the audit row
  from `POST /icard/generate` (`IcardAuditController.php:47`). Inferred.

### ADM-D08 (Minor): Confirm buttons accept a second click
- Screens: Leads "Mark as Converted", Admission "Move to Shortlist", Alumni "Add Result"
- Actual: two requests go out. Converted: two `PATCH /leads/66/status` 200. Shortlist: success toast plus error toast "QA Lead
  Alpha: Already in the Shortlist Pool." Alumni: result saved plus "This student already has a result for that exam and year."
- Caveat: reproduced with two scripted clicks in the same tick, which is faster than a human double click. ADM-D03 was
  reproduced with a real double click.

### ADM-D09 (Minor): Escape does not close several dialogs
- Add / Edit Lead modal, Admission timeline drawer, ID card History modal stay open on Escape (real key press). The Leads
  drawer does close.

### ADM-D10 (Minor): No way to delete a lead
- `DELETE /admin/leads/{id}` exists and `deleteLead` is exported from `src/lib/leadsApi.js`, but no screen calls it. A
  duplicate or mistaken lead (as produced by ADM-D03) cannot be removed.

### ADM-D11 (Minor): Admission emails are sent on one click
- `src/components/admission/AdmissionEmailDrawer.jsx:62` sends straight from "Send to N Students"; there is no confirm step,
  also for a bulk selection. Read from the code; the button was not clicked.

### ADM-D12 (Cosmetic): Raw phone validation message
- Leads: "Save Failed: phone invalid phone" / "phone invalid".

### ADM-D13 (Cosmetic): Students "Enrolled courses" count differs from the modal
- Cell counts courses only ("1 Course"); the modal total includes test series (2).

### ADM-D14 (Cosmetic): ID card wording
- History search with no match says "No ID cards have been printed yet."
- Success toast says "as a PDF" while an HTML print page opens.

### ADM-D15 (Cosmetic): Leads follow-up sort and range
- Ascending sort by next follow-up puts leads without a date first.
- A date range with From later than To gives "No leads found." with no hint.

### ADM-D16 (Minor): Student profile cannot be edited
- `/candidate-detail` has no edit control for name, DOB, contact or education. If editing is meant to be possible for version
  1 this is missing; if it is by design the staff workflow "edit profile fields" does not exist.

### ADM-D17 (Cosmetic): Small content mismatches
- Student 360: "Strong Subject: —" next to "Biology is the strongest section."
- Welcome email says "We will share your batch and class details with you shortly" for a student already in a batch.

## Demo / mock / placeholder findings

- `src/pages/IcardGeneratorPage.jsx:202` hard-coded `SAMPLE_PROFILE_ID = 1` (see ADM-D01).
- `src/lib/icardTemplate.js:60` builds the QR with `https://api.qrserver.com/v1/create-qr-code/`: the student ID goes to a
  third-party service and printing needs internet access. Read from the code; no QR was produced in this run.
- `public/templates/id-card-student/template-3` exists but `config.json` lists only templates 1 and 2.
- Browser tab title on every screen is "VegaPilot React Migration".
- `/enrollments` shows "Student #<id>" for enrollments whose student record is missing: 3,085 of 3,150 rows in this database
  (DB count). Likely a property of the local data; worth checking against production before release.
- `/candidate-profile` opens the detail screen with no id in the URL and hands the student over in
  `localStorage.selectedStudent` (`StudentManagementPage.jsx:312`); the detail page then adds `?id=`.
- Alumni is a derived list; nothing marks a student as alumni by hand.
- Seeded Selection Pool students (Gita, Jatin, Lata, Mohan) have a paid order and a batch but no row in
  `candidate_enrollments` for the course, and the Students list shows "0 Courses" for them; only Kavya Payer has one.
  The seeder inserts the purchase directly, so this is probably seed data and not the product. Not verified with a real payment.
- An admin can enroll a student straight into an invite-only course from Students (done in workflow 3).
- A lead marked Lost stays "Interested" in the Interest Pool (the contract says admissions do not follow the lead status).
- No "coming soon" text, dead buttons or invented fallback data were seen on the eight screens.

## Data created

- `leads` 66 "QA Lead Alpha" (Converted, bought ADM-DEMO-C1, 1 note, 2 mapped courses) and 65 "QA Lead Beta" (In Progress).
- `admission_applications` 17 (lead 66, Shortlist Pool, active, no invite sent) and 18 (lead 65, removed), with their
  `admission_events` 67 to 74.
- Demo student "Adm Demo Gita Shortlisted" (candidate 5592) added to batch "Adm Demo NEET 2027 - Alpha"
  (`candidate_batch_mapping` 563).
- `candidate_enrollments` 3315: Aarav Nair (Demo) on ADM-DEMO-C1, Premium, expiry 2020-01-01, left Suspended.
- Aarav Nair (Demo): one ended mentor assignment (Priya Menon (Demo)); parent link added and removed; blacklist and
  online/offline toggled and returned to the starting state.
- `alumni_results` 2 for Aditi Rao (Demo): added, edited, removed (`deleted=1`).
- `icard_print_audit` 1127 to 1131 (4 batch prints, 1 individual print).
- ADM-DEMO-C1 invite validity changed to 8 and back to 7.
- No emails, WhatsApp messages or payments were sent or started.
