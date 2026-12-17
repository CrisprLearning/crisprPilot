# QA: Assessments (Test Series, Exams, Quizzes, Recap Tests)

Tested on 28 Nov 2026 against the real local backend (`http://127.0.0.1:3004`, DB `crispr_learning`) as super admin, in the built-in browser at `http://127.0.0.1:5173`.
Screens covered: `/test-series-list`, `/exam-listing`, `/exam-creation-wizard`, `/exam-attempt-report`, `/quiz-listing`, `/quiz-creation`, `/quiz-attempt-report`, `/recap-tests`.
Result counts over 187 test cases: **PASS 151, FAIL 25, BLOCKED 3, NOT RUN 8**.
Defects: 0 Blocker, 5 Major, 11 Minor, 4 Cosmetic (several FAIL cases map to one defect). No page crashed; the only console errors were the expected 4xx responses of the negative tests.
Three parts of the requested workflows do not exist in the product and could not be walked: exam "save as draft" / schedule / visibility / manual question entry, quiz edit / unpublish / delete, and recap-test "generate / review / publish" (see Workflows and Defects).

How the checks were made: lists, filters, sorting and modal behaviour were driven through the page DOM (real React events) and read back from the page; the main write actions were also clicked with real pointer clicks where the pane allowed it; every write was confirmed in the database with a read-only query. Server-side validation was probed with `curl` using the same `X-Access-Token`.

## Re-test, 2 December 2026

Re-ran every FAIL and BLOCKED case from 28 Nov against the current working tree (console `http://127.0.0.1:5173`, API `http://127.0.0.1:3004`, DB `crispr_learning`), in the built-in browser with real key presses and pointer clicks where it mattered, DOM read-back, `curl` for the server checks and read-only tinker queries. Most of the defects were fixed: quiz and exam server validation, the quiz unverified/no-answer-key warning, the Exams sidebar entry, locked controls on an attempted exam, the double-submit on test series, the quiz stepper skip, Escape on Quiz Details, section-name and remove-section guards, the inverted date filter, the quiz wizard restore/decimal issues and the 1970 schedule. What still fails is the scope gaps that need an owner decision (DEF-13: no draft, schedule/visibility, marking choice or question authoring in the exam wizard, image-MCQ only in the quiz wizard), quiz edit/unpublish/delete (DEF-03) and the missing name for a test series (DEF-17). The quiz schedule has moved out of the quiz wizard into "Add to Batch Schedule" on the Quiz Listing, so EXM-161 was tested there. The three clipboard cases are still blocked by the test browser, which denies clipboard-write permission (`navigator.permissions` reports `denied`) even after a real click on a focused page.

Counts: re-run 28, now PASS 16, still FAIL 9, BLOCKED 3, not re-run 0.

| Case | 28 Nov | 2 Dec | Notes |
|---|---|---|---|
| EXM-019 | FAIL | PASS | Two `click()` calls on Create in the same tick: one `POST create-exam-series`, one series (60038), one row. Series deleted through the UI afterwards |
| EXM-029 | BLOCKED | BLOCKED | Real click on Copy Display Key (60038): toast "Copy failed / Could not copy the display key." The pane denies clipboard-write (`permissions.query` = denied), so the success path cannot be shown here |
| EXM-035 | FAIL | FAIL | Create drawer still has no name or description field; series still read "Series #id (not in the catalog)" (DEF-17) |
| EXM-036 | FAIL | PASS | After ticking "Allow multiple attempts": "Wait before another attempt (hours)" and "Solutions" (Not shown / For a limited time after the exam / Between two dates / Any time after the exam). Saved on 60038 as `reAttemptPeriod` 7200, `solutionAccessType` 3. Stored only; student apps do not enforce it yet (owner parked as later scope) |
| EXM-041 | FAIL | PASS | Sidebar Academics now has "Exams" (`/exam-listing`) right after Test Series |
| EXM-073 | FAIL | FAIL | Still fixed text "+4 / −1 ... fixed by the exam engine" (DEF-13) |
| EXM-081 | FAIL | PASS | With "QA Physics" present, typing "qa physics" shows "Another section is already called "qa physics". Give each section its own name." and + Add Section is disabled. The server also refuses duplicate names |
| EXM-082 | FAIL | PASS | ✕ on a section holding 1 picked question opens "Remove Section ... The 1 question picked for it will be removed with it." with Cancel / Remove Section; confirmed, section removed. An empty section is removed without asking (nothing is lost) |
| EXM-094 | FAIL | FAIL | No way to write a new question in the wizard; bank only (DEF-13) |
| EXM-100 | FAIL | FAIL | No draft action; create ends in Publish, edit in Save Changes (DEF-13) |
| EXM-101 | FAIL | FAIL | No schedule or visibility field in the wizard (DEF-13) |
| EXM-104 | FAIL | PASS | `?edit=50080` (5 attempts): banner plus "🔒 Locked" note; step 2 ↑ ↓ Edit ✕ and the add-section form are all disabled; step 3 all 104 bank checkboxes, Random Select and Clear disabled |
| EXM-106 | FAIL | PASS | `POST create-exam` with question 1000 in two sections and 999999: 422 "Question 1000 is in section 'A' and again in section 'B' ...; Question 999999 in section 'B' is not in the question bank." Nothing created |
| EXM-117 | FAIL | PASS | From 8 Nov 00:00, To 5 Nov 00:00: inline "To cannot be earlier than From (8 Nov, 2026, 12:00 am). The filter was not changed." The To value is refused |
| EXM-136 | FAIL | PASS | Quiz Details (QA Quiz E2E) closes on a real Escape key press |
| EXM-138 | FAIL | FAIL | Row actions are View Details, Add to Batch Schedule, View Attempts; no edit of the quiz itself and no API route (DEF-03) |
| EXM-139 | FAIL | FAIL | Every quiz still PUBLISHED; no unpublish action or route. A batch sitting (instance) can be removed, but not the quiz (DEF-03) |
| EXM-140 | FAIL | FAIL | No delete action or route for a quiz (DEF-03) |
| EXM-141 | FAIL | PASS | Quizzes 4, 7, 8 (`scheduledStart=1`) show "Open to all students" in the list and "OPEN —" in Details; no 1970 date |
| EXM-155 | FAIL | PASS | Removing #1632 shows "Removed from this quiz (1)" with Restore / Restore all; Restore brings it back (count 3 → 4) |
| EXM-158 | FAIL | FAIL | Custom questions are still image MCQ, single correct (DEF-13) |
| EXM-160 | FAIL | PASS | Typing 2.7: "Marks must be a whole number between 1 and 100 (no decimals)." and Next is disabled |
| EXM-161 | FAIL | PASS | The schedule is no longer in the wizard ("Batches, schedule and exam start codes ... are not set here"). In Add to Batch Schedule on quiz 16, a custom window closing before it opens gives "The window must close after it opens." and no request is sent. `add-quiz-to-batches?id=17` with end before start: 422 "End time must be after the start time." |
| EXM-162 | FAIL | PASS | From step 2, a real click on stepper step 4 lands on step 3 with toast "Step 3 is not complete / Quiz title is required." |
| EXM-168 | FAIL | PASS | Publishing with the Demo People bundle shows "Questions Without an Answer Key: 3 questions are not verified (#1633, #1634, #1635). 2 questions have no answer key (#1633, #1635) ..."; cancelled, nothing created |
| EXM-169 | FAIL | PASS | `POST create-quiz` with duration 0, no questions, marks 0: 422 with field errors for duration, markingScheme, questionsData. Nothing created |
| EXM-190 | BLOCKED | BLOCKED | Rank poster (quiz 15, Top 10) > Copy image: "Clipboard copy is not available here — use Download instead." The pane denies clipboard-write |
| EXM-213 | BLOCKED | BLOCKED | Code chip GSQNG7: fallback toast "Could not copy / The code is GSQNG7." The pane denies clipboard-write |

Still open:
- DEF-03 (Major): a quiz still cannot be edited, unpublished or deleted (EXM-138, EXM-139, EXM-140). Only its batch sittings can be renamed or removed. QA quizzes 16 and 17 and the old leftovers still cannot be removed.
- DEF-13 (Minor, scope gap, needs an owner decision): the exam wizard still has no draft, schedule/visibility, marking-scheme choice or question authoring (EXM-073, EXM-094, EXM-100, EXM-101). Quiz custom questions are still image MCQ only (EXM-158).
- DEF-17 (Minor): a test series still cannot be named (EXM-035). The re-attempt wait and solution access part is fixed (EXM-036).
- No new defects found during this re-test.

Data created during this re-test:
- Test series 60038 (Demo Practice Paper 1, Premium, multiple attempts, 2 h wait, solutions any time): created by the EXM-019 double-submit test, then deleted through the UI (soft-deleted, `deleted=1`).
- Nothing else was saved. The quiz "QA Retest Quiz 0212 (safe to delete)" and exam "QA Retest Exam 0212" were walked up to the publish confirmation and abandoned. The `curl` probes were refused with 422, so nothing was written.


### Owner decisions and changes after the re-test (2 December 2026)

| Case | Decision | Outcome |
|---|---|---|
| EXM-138 | A quiz can be edited while it has no attempts and no sitting has started or ended | Built. Quiz Listing has "Edit Quiz"; it is disabled with the reason once locked, and the server refuses with 409 `quiz_locked`. Future sittings take the new content. |
| EXM-139 | Add unpublish (moves to Draft) | Built. "Move to Draft" and "Publish" on the Quiz Listing, with a status filter. A draft is hidden from students and cannot be started. Refused while a sitting is in progress or upcoming sittings exist (they are listed, to remove first). |
| EXM-140 | Quiz delete is expected to be absent | N/A (owner decision). |
| EXM-073 | Marking scheme choosable; scoring follows it | Built. Per-exam marks for correct (1 to 20) and wrong (0 to −10), with presets +4/−1, +4/0, +1/0, +3/−1. Scoring, maximum marks and reports use the exam's scheme; existing exams set to +4/−1; locked after the first attempt; stored reports are never re-scored. The legacy PHP pages in the CrisprTechApp repo still score +4/−1. |
| EXM-094 | Writing a question in the exam wizard is not expected | N/A (owner decision). |
| EXM-100 | Draft or publish when creating; move to draft | Built. "Save as Draft" / "Publish Exam"; "Move to Draft" refused once a student has started; Drafts tile and filter; duplicates are created as drafts. |
| EXM-101 | No schedule or visibility in the wizard is expected | N/A (owner decision). |
| EXM-158 | Image MCQ only for custom quiz questions is expected | N/A (owner decision). |
| EXM-035 | Name a test series | Built. Name and description on create and edit, shown in the list, the catalog picker and the schedule pickers. Students see the catalog product title, as before. |

Migrations: `2026_12_12_100010_add_marking_scheme_to_exam_config`, `2026_12_12_100011_add_name_to_exam_series_config` (both run locally). QA records: quiz 29 (Draft), exam 50099 (Draft, +3/−1), series 60039.

## Second re-test, 2 December 2026

Verdict: the features built after the first re-test work: quiz Move to Draft / Publish (a draft is hidden from students and cannot be started), the exam marking scheme (presets, limits, max marks, lock after attempts), exam Save as Draft / Publish / Move to Draft (refused once started) and test series name and description. One new Major defect: reopening a quiz in Edit Quiz brings back every question of its bundles, including ones the quiz had dropped, so saving without noticing changes the quiz (DEF-24); EXM-138 is marked FAIL for that, although the lock and the save itself work. Run in the built-in browser on `http://127.0.0.1:5173` with real clicks and key presses, DB read-back with tinker, `curl` with the admin token, and a short-lived student token (candidate 5259, local only) for the student-side checks. Checked 12, PASS 4, still FAIL 1, BLOCKED 3, N/A (owner decision) 4.

| Item | Before | Now | Notes |
|---|---|---|---|
| EXM-138 | FAIL | FAIL (DEF-24) | Quiz 22 (3 attempts): "Edit Quiz" disabled with "Students have already attempted this quiz (3 attempts), so it can no longer be edited."; `update-quiz?id=22` and `?id=15` give 409 `quiz_locked`. Quiz 29 (no attempts): Edit Quiz opens `/quiz-creation?edit=29`, duration changed 25 → 30, Save Changes asks to confirm, DB `duration` 30, `uniqueID` unchanged (0VSZAMGE). But step 2 showed 5 questions (#1636, #1632–#1635) while the quiz has 2 (#1636, #1632): see DEF-24. Removed the 3 by hand before saving; DB `questionsData` still the 2. |
| EXM-139 | FAIL | PASS | Quiz 29: Publish (confirm "Publish Quiz …") → PUBLISHED; student `GET /student/quiz/details?key=81938947…` returned the quiz. Move to Draft (confirm "Students will no longer see it or be able to start it …") → DRAFT, toast "Quiz moved to Draft. Students no longer see it."; student details then `quiz_not_found`, `start-quiz` 409 `quiz_inactive`, no attempt row. Refusals: quiz 15 409 `quiz_in_progress` naming the sitting; quiz 22 409 `quiz_has_upcoming_sittings` listing the 2 sittings. Status filter "All statuses" present. |
| EXM-140 | FAIL | N/A (owner decision) | No delete for a quiz, as decided. |
| EXM-073 | FAIL | PASS | Wizard step 1 has presets +4/−1, +4/0, +1/0, +3/−1 and Custom. Typing 25 gives "Marks for a correct answer must be a whole number from 1 to 20."; deduction 11 gives "… from 0 to 10." Exam 50100 with +4/0 and 2 questions: Summary "Maximum Marks 8"; DB `marksCorrect` 4, `marksWrong` 0; API `maxMarks` 8. Exam 50099 opens with +3/−1 selected and editable, API `maxMarks` 6. `?edit=50094` (8 attempts): presets and both fields disabled, "Locked: students have attempted this exam, so its marking scheme cannot be changed." Server lock read in `ExamBuilderService::updateExam` (409 `exam_has_attempts`); not probed by a write, to leave the demo exam alone. Other exams untouched. |
| EXM-094 | FAIL | N/A (owner decision) | Bank only, as decided. |
| EXM-100 | FAIL | PASS | Summary step has "Save as Draft" and "Publish Exam". Save as Draft created 50100 with `status` 2; Drafts tile went 1 → 2. Publish Exam (confirm) → ACTIVE; Move to Draft on 50100 (no attempts, confirm) → DRAFT. Move to Draft on 50094: "Cannot Move to Draft — Students have already started "Demo Grand Mock 1" … Make it inactive instead"; API PATCH status 2 → 409 `exam_has_attempts`, status still 1. Duplicate Exam on 50100 made 50101 "(Copy)" as DRAFT (then deleted). Student start refuses an exam whose status is not 1 (`ExamAttemptService`, read in code). |
| EXM-101 | FAIL | N/A (owner decision) | No schedule or visibility in the wizard, as decided. |
| EXM-158 | FAIL | N/A (owner decision) | Custom quiz questions are image uploads only, as decided. |
| EXM-035 (DEF-17) | FAIL | PASS | Create drawer has Name ("For staff. Students see the title of the catalog product …") and Description. Created 60040 "QA R2 Series 0212" with a description: list shows both. Edit Series renamed it "QA R2 Series 0212 Edited" (DB `name`, `description` checked). Catalog > New Catalog Item > Test Series picker lists "QA R2 Series 0212 Edited · 1 exam" and "QA Named Series (renamed) · 1 exam". Unnamed series show their display key there but "Series #id" in the list (not a defect, just different). |
| EXM-029 | BLOCKED | BLOCKED | Copy Display Key on 60040 (real click): "Copy failed"; `clipboard-write` permission still `denied` in the pane. |
| EXM-190 | BLOCKED | BLOCKED | Not re-walked: same pane-wide clipboard denial as EXM-029. |
| EXM-213 | BLOCKED | BLOCKED | Not re-walked: same reason. |

Still open
- DEF-24 (NEW, Major, case EXM-138): Edit Quiz reloads the full contents of every bundle the quiz draws from, so questions the quiz had dropped come back.
  - Steps: Quiz Listing > quiz 29 "QA Edit Quiz 1202 revised" (DB `questionsData` = #1636, #1632) > Edit Quiz > Next to step 2, or straight to step 4.
  - Expected: step 2 lists the quiz's 2 questions, with #1633, #1634, #1635 under "Removed from this quiz".
  - Actual: "Selected: 2 bundle(s), 5 question(s) ready"; step 2 "Questions from Bundles (5)" lists #1636, #1632, #1633, #1634, #1635 and no removed list; step 4 preview "Total Questions 5", "Maximum Marks 10". Saving as is would store 5 questions. Seen twice, also after a full reload. `GET /admin/quiz/get-quiz?id=29` returns the correct 2 questions, so the fault is in the page.
  - Likely cause (not changed): in `src/pages/QuizCreationPage.jsx` the effect that picks the bundles (around line 243) sets `editBundlesAppliedRef` and calls `setInitialBundleIds(ids)`; the next effect (around line 260) runs in the same pass while `initialBundleIds` is still `[]`, so `[].every(...)` is true, `removed` is `[]` and the baseline is fixed with nothing removed.
  - Severity: Major (an edit can quietly add questions back to a quiz).
- DEF-13 parts EXM-094, EXM-101, EXM-158 and DEF-03 part EXM-140: closed as N/A by owner decision.
- The three clipboard cases stay BLOCKED by the test browser.

Data created
- Exam 50100 "QA R2 Draft Exam 0212 (safe to delete)" (+4/0, section "QA Biology", questions 1000 and 1001), left as DRAFT.
- Exam 50101 "QA R2 Draft Exam 0212 (safe to delete) (Copy)": made by Duplicate, then deleted from the console.
- Test series 60040 "QA R2 Series 0212 (Edited)" with Demo Practice Paper 1: created, renamed, then deleted from the console.
- Quiz 29: duration changed 25 → 30 min; published, then moved back to Draft (ends as DRAFT, 2 questions).
- A student access token for candidate 5259, kept only in the session scratchpad (not in the project); no quiz or exam attempt was made.
- Nothing else. A catalog item drawer was opened to read the series picker and closed without saving.

## Test cases

### Test Series (`/test-series-list`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| EXM-001 | Page loads | Open `/test-series-list` | Header "Test Series Management", description, table of series, no console error | PASS | 13 series at start; `GET /admin/exam/series` 200 |
| EXM-002 | Header action | Look at header | One action shown as a plain button "Create Test Series" | PASS | |
| EXM-003 | Row content | Compare a row with the API | Product title or "Not in the catalog", `Series #id · displayKey`, first 3 exam titles "+N more", exam count, Free/Premium badges, attempts, status | PASS | "+1 more" seen on series 60035 with 4 exams |
| EXM-004 | Search by exam title | Type `Demo IAT` | Only series holding matching exams (debounced) | PASS | 2 rows (60029, 60030) |
| EXM-005 | Search by series ID | Type `60031` | Only series 60031 | PASS | |
| EXM-006 | Search no match | Type `zzzqqq` | Empty state "No Test Series Found" with Clear Filters | PASS | |
| EXM-007 | Clear Filters | Click Clear Filters in the empty state | Search cleared, full list back | PASS | |
| EXM-008 | Status filter Inactive | All Status > Inactive | Only inactive series | PASS | 1 row (60031) |
| EXM-009 | Status filter Active | All Status > Active | No inactive rows, count drops | PASS | 12 of 13 |
| EXM-010 | Pagination | Click page 2, check Previous/Next | Rows 11-13, Next disabled on last page | PASS | |
| EXM-011 | Page size | Show 10 > Show 20 | All rows on one page, pager collapses to 1 | PASS | |
| EXM-012 | Kebab menu | Open a row's kebab, click outside | Edit Series, Deactivate/Activate, Copy Display Key, Delete Series; closes on outside click | PASS | |
| EXM-013 | Create drawer opens | Click Create Test Series | Drawer "Create Test Series", exam cards 6 per page, Create button disabled with 0 exams | PASS | 33 active exams, 6 pages |
| EXM-014 | Exam picker search | Search `Demo Practice`, `50086`, `nonexistentzz` | Filters by title and by ID; no-match message | PASS | |
| EXM-015 | Inactive exams hidden in picker | Search an inactive exam (`Demo Practice Paper 2`) | Not offered | PASS | |
| EXM-016 | Exam picker pagination | Click page 2 | Next 6 exams, "Showing 7-12 of 33 exams" | PASS | |
| EXM-017 | Per-exam access | Select an exam | Defaults to Premium; Free/Premium radio and "Allow multiple attempts" appear; summary counts update | PASS | |
| EXM-018 | Create series (happy path) | Select 2 exams (1 Free + multi-attempt, 1 Premium), Create | Toast with display key, drawer closes, new row first | PASS | Series 60035; DB `exam_series_config.testsIncluded` matches |
| EXM-019 | Double-submit on create | Fire two clicks on Create in the same tick | One series created | FAIL | Two series created (60034, 60035). See DEF-08. A real mouse double-click (EXM-022) sends one request |
| EXM-020 | Edit drawer prefill | Kebab > Edit Series | Title "Edit Test Series #id", status select, the series' exams listed first and selected | PASS | |
| EXM-021 | Edit: cannot save with 0 exams | Deselect every exam | Update button disabled | PASS | |
| EXM-022 | Edit: add an exam, real double-click on Update | Add `Demo Practice Paper 5`, double-click Update Test Series | One `PUT /series/{id}`, toast "Test series updated", row shows 3 exams | PASS | 1 PUT observed; DB updated |
| EXM-023 | Edit: status via drawer | Set Status = Inactive, Update | Row shows INACTIVE after reload | PASS | DB `active=0` |
| EXM-024 | Escape closes drawer without saving | Change selection, press Escape | Drawer closes, row unchanged | PASS | No "discard changes" prompt (by design here) |
| EXM-025 | Backdrop click closes drawer | Mouse down on backdrop | Drawer closes | PASS | |
| EXM-026 | Deactivate: cancel | Kebab > Deactivate > Cancel | Confirm dialog names the series; status unchanged | PASS | |
| EXM-027 | Deactivate: confirm | Kebab > Deactivate > Deactivate | Toast "Test series deactivated.", menu item becomes Activate | PASS | |
| EXM-028 | Activate | Kebab > Activate | No confirm, toast "Test series activated.", ACTIVE | PASS | |
| EXM-029 | Copy Display Key | Kebab > Copy Display Key | Toast "Copied" | BLOCKED (clipboard needs a focused window; test pane is backgrounded) | The failure path was seen: toast "Copy failed / Could not copy the display key." |
| EXM-030 | Delete: cancel | Kebab > Delete Series > Cancel | Row stays | PASS | Dialog: `Delete "Series #60034" (2 exams)? This cannot be undone.` |
| EXM-031 | Delete: confirm | Kebab > Delete Series > Delete | Row gone, total drops | PASS | DB `deleted=1` for 60034 |
| EXM-032 | Delete a series sold by a catalog product | Delete series 60029 | 409 shown as an error toast | NOT RUN (did not risk the demo product's series) | Client code shows the toast path; server 404 for unknown id confirmed by curl |
| EXM-033 | Server validation: empty series | `POST /create-exam-series {"examsIncluded":[]}` | 422 with message | PASS | "A test series needs at least one exam" |
| EXM-034 | Add a newly created exam to a series | Edit series 60035, search `QA Exam Wizard`, select as Free, Update | Series shows 4 exams, 2 Free 2 Premium | PASS | |
| EXM-035 | Name a test series | Look for a name field | A series can be named | FAIL | No name/description field exists: a series is identified only by its catalog product or `Series #id`. See DEF-17 |
| EXM-036 | Re-attempt period / solution access | Look for the fields in the editor | Editable | FAIL | The API stores `reAttemptPeriod` and `solutionAccessType` but the editor has no control for them (always 0). See DEF-17 |

### Exam Listing (`/exam-listing`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| EXM-040 | Page loads | Open `/exam-listing` | Header, stat cards (Total/Active/Inactive), table | PASS | 39 / 33 / 6 at start, matches `meta.counts` |
| EXM-041 | Reach the page from the sidebar | Look for an Exams entry in the sidebar | A link to Exam Listing | FAIL | No sidebar entry and no link from Test Series; only Spotlight search ("Exams") or the URL. See DEF-04 |
| EXM-042 | Search by title | Type `Demo IAT` | Matching exams only | PASS | 50079, 50080 |
| EXM-043 | Search by ID | Type `50084` | That exam | PASS | |
| EXM-044 | Search by description | Type `withdrawn` | Exams whose brief matches | PASS | 50085, 50084 |
| EXM-045 | Search by display key | Type the first block of a display key | That exam | PASS | |
| EXM-046 | Search no match | Type `zzzqq` | "No exams found" message | PASS | Pager still rendered under the empty state ("Showing 0 to 0 of 0") |
| EXM-047 | Status filter | All Status > Inactive / Active | 6 inactive / 33 active | PASS | |
| EXM-048 | Stat cards filter | Click Inactive, Active, Total cards | Same as the status filter; dropdown label follows | PASS | |
| EXM-049 | Sort each sortable column | Click Exam ID, Exam Name, Questions, Duration, Status twice | Ascending then descending, server-side | PASS | All 5 verified both ways |
| EXM-050 | Pagination | Next, page 4 | 11-20; last page 31-39, Next disabled | PASS | |
| EXM-051 | Page size | Show 50 | 39 rows on one page | PASS | |
| EXM-052 | Kebab menu | Open kebab | View Details, View Attempts, Edit Exam, Duplicate Exam, Make Inactive/Active, Delete Exam | PASS | |
| EXM-053 | View Details drawer | Kebab > View Details on 50079 | Title, brief, ID, display key, dates, status, duration, questions, max marks, attempts, sections with question IDs, terms, settings, series | PASS | Matches `GET /exams/50079` |
| EXM-054 | Details via title click | Click the exam title | Same drawer | PASS | |
| EXM-055 | Details close | Escape, X, backdrop | Drawer closes | PASS | |
| EXM-056 | Delete refused: in a series | Delete 50079 > Delete Exam | Error toast, row stays | PASS | "This exam is part of 2 test series. Remove it from them first." (409) |
| EXM-057 | Delete refused: has attempts | Delete 50085 | Error toast, row stays | PASS | "This exam has been attempted, so it cannot be deleted. Make it inactive instead." (409) |
| EXM-058 | Make Inactive: cancel | Kebab > Make Inactive > Cancel | Unchanged | PASS | Dialog warns it is part of 1 test series |
| EXM-059 | Make Inactive: confirm | Confirm | Toast "Exam Deactivated", badge INACTIVE, menu shows Make Active | PASS | |
| EXM-060 | Make Active | Kebab > Make Active | Toast "Exam Activated", ACTIVE | PASS | |
| EXM-061 | Duplicate | Kebab > Duplicate Exam on 50095 | Toast, copy "(Copy)" created inactive, first row | PASS | 50096 created |
| EXM-062 | Delete (happy path) | Delete the copy 50096 | Row gone, totals drop | PASS | DB `deleted=1` |
| EXM-063 | View Attempts link | Kebab > View Attempts | Opens `/exam-attempt-report?exam=<id>` | PASS | |
| EXM-064 | Edit link | Kebab > Edit Exam | Opens `/exam-creation-wizard?edit=<id>` | PASS | |
| EXM-065 | Find the new exam with every filter | After publishing: search title, search display key, Active filter, Inactive filter | Found by title, key and Active; absent under Inactive | PASS | |

### Exam Creation Wizard (`/exam-creation-wizard`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| EXM-070 | Wizard opens | Exam Listing > Create New Exam | Step 1 of 4, "Create New Exam" | PASS | |
| EXM-071 | Title required | Next with empty title, then with spaces | Toast "Please enter an exam title.", stays on step 1 | PASS | |
| EXM-072 | Title max length | Inspect title input | `maxLength` 100 | PASS | |
| EXM-073 | Marking scheme | Look at Exam Configuration | Marking scheme can be chosen | FAIL | Fixed text "+4 / −1 ... fixed by the exam engine"; not configurable. See DEF-13 |
| EXM-074 | Toggles | Toggle Question Challenge off, Section Switching | State kept and shown on Summary ("Challenge Disabled") | PASS | Saved as `challengeQuestionAllowed=0` |
| EXM-075 | Step 2 needs a section | Next with no section | Toast "Add at least one section." | PASS | |
| EXM-076 | Section validation | Add with no name; with 1 question; with 0 duration | Three distinct toasts, nothing added | PASS | |
| EXM-077 | Add sections | Add QA Biology (10 min, 3), QA Chemistry (15, 2), QA Temp (5, 2) | Listed with order badges; Total 30 min · 7 questions | PASS | |
| EXM-078 | Reorder sections | ↓ on #1, ↑ on #2, ↑ on #1 | Order swaps and renumbers; ↑ at top is a no-op | PASS | |
| EXM-079 | Edit section: cancel | Edit, change name, Cancel | Unchanged | PASS | |
| EXM-080 | Edit section: save | Edit QA Temp > QA Physics, Save Changes | Updated | PASS | |
| EXM-081 | Duplicate section names | Add a second "QA Physics" | Refused or warned | FAIL | Accepted silently. See DEF-14 |
| EXM-082 | Remove section | Click ✕ on a section | Asks to confirm, then removes | FAIL | Removed immediately with no confirmation (its picked questions go with it). See DEF-14 |
| EXM-083 | Step 3 loads the question bank | Next to step 3 | Section tabs with 0/N, bank table | PASS | 102 questions |
| EXM-084 | Subject / level filters | Biology; Biology + Hard | Table filtered | PASS | 32; 2 |
| EXM-085 | Pick questions manually | Tick 3 questions | Counter 3/3, chips Q1..Q3, tab turns 100% | PASS | |
| EXM-086 | Section full | With 3/3, try others / Random Select | Other checkboxes disabled; "Already Full" toast | PASS | |
| EXM-087 | Remove via chip | Click × on a chip | Removed and renumbered | PASS | |
| EXM-088 | Step 3 incomplete | Next with an unfilled section | Toast "Fill all sections before proceeding." | PASS | |
| EXM-089 | Filters are per section | Switch section tab | Filters reset for the other section | PASS | |
| EXM-090 | Random Select modal validation | Open; 0 requested; request more than remaining | Apply disabled when empty or over; red "Exceeds" note | PASS | |
| EXM-091 | Random Select apply | Easy 1 + Hard 1 with subject Chemistry | 2 chemistry questions added, toast | PASS | |
| EXM-092 | Clear section | Click Clear | Section back to 0/N | PASS | |
| EXM-093 | Random Select close | Click the scrim | Modal closes, nothing added | PASS | |
| EXM-094 | Add a question manually (author a new one) | Look for a "new question" entry in the wizard | Possible | FAIL | Not offered: questions can only be picked from the question bank. See DEF-13 |
| EXM-095 | Same question in two sections | Tick a question already used by another section | Blocked | NOT RUN (UI) | Code check: `toggleQuestion` only looks at the current section, so the UI allows it; the API accepts it (EXM-106) |
| EXM-096 | Summary | Step 4 | Title, brief, marking, toggles, per-section cards with Complete, totals (3 sections, 30 min, 7 questions, 28 marks) | PASS | |
| EXM-097 | Preview Exam | Preview; Next to the end; section tab jump; Close | Question image, subject/chapter/level, section-aware counters, Next disabled at the end | PASS | Images load (1800 px wide) |
| EXM-098 | Publish with an unverified question: cancel | Publish (exam holds #2500, unverified) > Cancel | Dialog "Unverified Questions", nothing created | PASS | `POST create-exam` 422 then stop |
| EXM-099 | Publish Anyway | Publish > Publish Anyway | Created, redirect to Exam Listing, new row first | PASS | Exam 50095; DB row checked (sections, toggles, status 1) |
| EXM-100 | Save as draft | Look for a draft action | Exam can be saved as a draft | FAIL | No draft: the only action is Publish, which creates an ACTIVE exam. See DEF-13 |
| EXM-101 | Schedule / visibility | Look for schedule or visibility fields | Present | FAIL | None in the wizard or the API. See DEF-13 |
| EXM-102 | Reopen and edit | Kebab > Edit Exam on 50095 | "Edit Exam #50095", all steps prefilled | PASS | |
| EXM-103 | Edit and save, real double-click | Change title, toggle switching off, swap #2500 for #1003, double-click Save Changes | One PUT, redirect, listing shows the new title | PASS | 1 `PUT /exams/50095` |
| EXM-104 | Edit an attempted exam | Edit 50080 (5 attempts) | Banner says sections/questions are locked and the controls are disabled | FAIL | Banner shown, but every section/question control stays enabled; the change is refused only at Save (409 toast). See DEF-06 |
| EXM-105 | Edit link with a bad ID | `?edit=abc`, `?edit=999999` | Clear error states | PASS | "The exam ID in the link is not valid." / "Exam not found" + Retry |
| EXM-106 | Server validation of questions | `POST create-exam` with a question in two sections and a non-existent question id | 422 | FAIL | 200, exam 50097 created (then deleted by QA). See DEF-05 |
| EXM-107 | Server validation of title | `POST create-exam` with empty title | 422 | PASS | "Title is mandatory" |
| EXM-108 | Leave with unsaved work | Fill the wizard, click "← Back to Exams" | Asks before discarding | NOT RUN | Code: the button calls `navigate('/exam-listing')` directly (line 592); expected to discard silently. See DEF-12 |

### Exam Attempt Report (`/exam-attempt-report`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| EXM-110 | Report loads | Open `?exam=50079` | Title, exam line, 4 stat cards, table | PASS | 12 attempts, 10 completed, 2 in progress |
| EXM-111 | Totals correct | Recompute the average from the rows | Avg score 34.7 of 80 (43.4%) | PASS | (72+64+64+51+40+33+20+8+0−5)/10 = 34.7 |
| EXM-112 | Ranks and ties | Read the Rank column | Equal scores share a rank, next rank skips; in-progress rows show "-" | PASS | 1, 2, 2, 4 ... |
| EXM-113 | Sorting | Click Rank, Student Name, Roll Number, Score, Strike Rate twice | Asc/desc each | PASS | In-progress rows stay last for rank/score |
| EXM-114 | Search | `aditi`; `DEMO-EXAM-01`; `nomatchzz` | By name; by roll number; "No Results Found" | PASS | |
| EXM-115 | Filter: status | Filter > Completed / In Progress | 10 / 2 rows | PASS | Stat cards keep the exam-wide totals |
| EXM-116 | Filter: date range | From 5 Nov; To 8 Nov | 9 rows; 4 rows | PASS | |
| EXM-117 | Filter: inverted range | To earlier than From | Validation message | FAIL | Silently shows "No Results Found". See DEF-15 |
| EXM-118 | Clear Filters | Click Clear Filters | All rows, date inputs emptied | PASS | |
| EXM-119 | Filter: course and batch | Course "Demo IAT 2027 - Test Series", then a batch | Rows limited to enrolled students | PASS | 1 row for the course, 0 for batch Morning A; membership not cross-checked in the DB |
| EXM-120 | Attempt details | Click a student name | Modal with status, rank, score, percentage, strike rate, time taken, started/completed | PASS | No per-section or per-question breakdown is offered |
| EXM-121 | Export column rules | Export Rank List to PDF; untick Name then Roll; Rank then Score | One of each pair stays ticked | PASS | |
| EXM-122 | Export output | Export PDF with Roll + Score only | A print view opens in a new tab with the chosen columns; toast "Export Ready" | PASS | `window.open` captured: 12 data rows, header "Demo IAT Full Mock 1 — Rank List". It is the browser's print-to-PDF, not a generated file; in-progress students are included with "-" |
| EXM-123 | Another Exam | Click Another Exam, choose an exam | Picker lists every exam with its attempt count; URL changes | PASS | 40 options |
| EXM-124 | Unknown exam | `?exam=999999` | Error state with Retry | PASS | "Exam not found" |
| EXM-125 | Exam with no attempts | `?exam=50095` | Zero cards, "No students have attempted this exam yet." | PASS | |
| EXM-126 | Rank poster | Look for a rank poster action | Offered | NOT RUN (not offered) | Rank poster exists only on the quiz report |

### Quiz Listing (`/quiz-listing`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| EXM-130 | Page loads | Open `/quiz-listing` | Header, plain "Create Quiz" button, table | PASS | 11 quizzes at start |
| EXM-131 | Search | `weekly`; `Local test data`; `zzzqq` | By title; by description; "No Quizzes Found" | PASS | |
| EXM-132 | Sorting | Quiz Title, Questions, Duration, Schedule, Created twice | Asc/desc each | PASS | |
| EXM-133 | Pagination and page size | Page 2; Show 20 | 11th row; all 11 | PASS | |
| EXM-134 | Row actions | Open kebab | View Details, View Report | PASS | Those are the only two actions |
| EXM-135 | View Details | Kebab > View Details on Demo Weekly Quiz 1 | Questions, duration, max marks, multiple attempts, schedule, status, unique ID, batches | PASS | Batch id 41 shown as "Demo IAT 2027 - Morning A" |
| EXM-136 | Details: Escape | Press Escape | Closes | FAIL | Does not close (X and CLOSE work). See DEF-11 |
| EXM-137 | Attempts modal | Click "6 Students" | Totals, per-student rows, 5 per page, page 2 | PASS | 6 completed |
| EXM-138 | Edit a quiz | Look for Edit | Quiz can be edited | FAIL | No edit action and no API route. See DEF-03 |
| EXM-139 | Publish / unpublish | Look for a status action | Quiz can be unpublished | FAIL | Every quiz is PUBLISHED; no status action or route. See DEF-03 |
| EXM-140 | Delete a quiz | Look for Delete | Quiz can be deleted | FAIL | No delete action or route. See DEF-03 |
| EXM-141 | Legacy schedule values | Rows with `scheduledStart=1` | "Not set" | FAIL | Shown as "1 Jan 1970 5:30 am". See DEF-20 |

### Quiz Creation (`/quiz-creation`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| EXM-150 | Wizard opens | Quiz Listing > Create Quiz | 4-step wizard, bundles listed, Next disabled | PASS | 2 bundles |
| EXM-151 | Step 1 guard | Click stepper step 2 with no bundle | Toast "Please select at least one bundle" | PASS | |
| EXM-152 | Select / deselect bundle | Click a bundle, a second, deselect it | Question counts load; summary "1 bundle(s), 4 question(s) ready" | PASS | |
| EXM-153 | Review step | Next | Bundle questions with ID, verified flag, level, subject | PASS | Only metadata is shown, not the question itself (DEF-18) |
| EXM-154 | Remove a bundle question | Remove on #1632 | Count 4 > 3 | PASS | |
| EXM-155 | Restore a removed question | Go back, deselect and reselect the bundle | Question returns | FAIL | Stays removed for the whole session. See DEF-18 |
| EXM-156 | Custom question: wrong file type | Choose a `.txt` | Toast "is not an image" | PASS | |
| EXM-157 | Custom question: image | Choose a PNG | Card with thumbnail, Correct Answer and Level selects | PASS | |
| EXM-158 | Several question types | Look for a type choice | More than one type | FAIL | Custom questions are always image MCQ, single correct, A-D. See DEF-13 |
| EXM-159 | Configure: required fields | Empty title; duration 0 / −5; custom marks 0; empty start date | Next disabled each time | PASS | |
| EXM-160 | Configure: decimal custom marks | Custom marks 2.7 | Rejected or rounded visibly | FAIL | Accepted and silently floored to 2. See DEF-18 |
| EXM-161 | Configure: end before start | End date earlier than start | Blocked | FAIL | Next stays enabled; the API also accepts it (EXM-168). See DEF-01 |
| EXM-162 | Skip the configure step | From step 2 click stepper step 4, Publish | Blocked until configured | FAIL | Step 4 opens; Publish only checks the title ("Quiz title is required."). See DEF-09 |
| EXM-163 | Batch limit and multiple attempts | Tick a batch and the multiple-attempts box | Shown on the preview | PASS | |
| EXM-164 | Preview | Step 4 | Title, description, 4 questions, 15 min, max marks 8, scheme, schedule, attempts, batches, breakdown | PASS | |
| EXM-165 | Publish: custom answer missing | Publish with no correct answer on the custom question | Toast "Set the correct answer for every custom question." | PASS | |
| EXM-166 | Publish: cancel | Publish > Cancel | Nothing created | PASS | |
| EXM-167 | Publish | Publish > Publish | Bundle created for the custom question, question uploaded, quiz created, toast with unique ID, redirect | PASS | Quiz 16 `YDXPXA4S`; DB row checked (4 questions at 2 marks, batch [41], schedule) |
| EXM-168 | Unverified-question warning | Publish a quiz holding unverified questions | "Unverified Questions" dialog | FAIL | Quiz 16 holds #1633, #1634, #1635 (`verified=0`, two with an empty answer key); no warning. See DEF-02 |
| EXM-169 | Server validation | `POST create-quiz` with duration 0, no questions, marks 0, end before start | 422 | FAIL | 200, quiz 17 created. See DEF-01 |
| EXM-170 | Header back button | Click "Back to Questions" | Returns to Quiz Listing | NOT RUN | Code: it goes to `/practice-questions` although the page is entered from Quiz Listing (line 353) |

### Quiz Attempt Report (`/quiz-attempt-report`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| EXM-180 | Report loads | Quiz Listing > View Report on Demo Weekly Quiz 1 | Header cards, stat cards, table | PASS | `?quiz=15` |
| EXM-181 | Totals correct | Recompute | 6 attempts, 6 completed, avg 50% | PASS | (80+68+56+44+32+20)/6 = 50 |
| EXM-182 | Sorting | Rank, Student Name, Roll Number, Percentage twice | Asc/desc | PASS | |
| EXM-183 | Search | `diya`; `zzz` | 1 row; "No Results Found" | PASS | |
| EXM-184 | Filters modal | Filters > Status In Progress > Apply; Clear | 0 rows and a filter-count badge; Clear restores | PASS | Date range and course/batch controls present, not exercised here |
| EXM-185 | Re-evaluate: confirmation | Re-evaluate Responses > Cancel | Modal states 6 completed attempts, cannot be undone; Cancel closes | PASS | |
| EXM-186 | Re-evaluate: run | Confirm | Scores recalculated | NOT RUN (would overwrite the seeded demo scores other testers rely on) | |
| EXM-187 | Export rank list | Export Rank List to PDF > Export PDF | Print view with all columns, toast | PASS | 6 rows captured |
| EXM-188 | Rank poster: type chooser | Click the poster button | 5 poster types with available counts | PASS | |
| EXM-189 | Rank poster: design and download | Top 10 List > Design Poster > Download PNG | 1920×1080 canvas with the ranked students; PNG download; toast | PASS | Download `demo-weekly-quiz-1-top10-list.png` (blob) captured |
| EXM-190 | Rank poster: copy image | Copy image | Image on the clipboard | BLOCKED (clipboard needs a focused window) | |
| EXM-191 | No quiz selected | Open `/quiz-attempt-report` | Message and Back | PASS | |
| EXM-192 | Unknown quiz | `?quiz=99999` | "This quiz was not found." + Retry | PASS | |
| EXM-193 | Quiz with no attempts | `?quiz=17` | Zero cards, empty message | PASS | |

### Recap Tests (`/recap-tests`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| EXM-200 | Page loads | Open `/recap-tests` | Header, "New Recap Test" button, table | PASS | 1 test at start |
| EXM-201 | Search | By title, by code `2SS88N`, `zzz` | Matches; "No Recap Tests Found" | PASS | |
| EXM-202 | Editor opens | New Recap Test | Title, brief, scoring, Timed, LaTeX, one blank question, "1 of 20" | PASS | |
| EXM-203 | Validation chain | Save empty; with title only; with question text only; with options but no answer | One toast and inline error per step: title, question, option A, right answer | PASS | |
| EXM-204 | Scoring scheme | Switch +4/−1/0 and +1/0/0 | Maximum marks 4 / 1 | PASS | |
| EXM-205 | Timed | Tick Timed; minutes 0-60, seconds in steps of 5 | Timer label updates | PASS | Set to 0 min 5 sec |
| EXM-206 | LaTeX | Tick Enable LaTeX | Hint text changes; `$2+2$` renders in preview | PASS | KaTeX node present |
| EXM-207 | Remove / add option | Remove option A while B is the answer; Add option D | Answer follows its option; option re-added | PASS | "4" stayed the marked answer |
| EXM-208 | Add image question | Add question > Image; choose a `.txt`, then a PNG | "Unsupported image" toast; PNG uploads and shows | PASS | Uploaded to Bunny test storage |
| EXM-209 | Image question needs an answer | Save without marking | Toast "Question 2: mark one of its options..." | PASS | |
| EXM-210 | Reorder questions | Move up / Move down | Order changes and back | PASS | |
| EXM-211 | Escape with unsaved changes | Escape > Cancel | "Discard changes" confirm; editor stays | PASS | |
| EXM-212 | Create, double click | Two clicks 60 ms apart on Create Recap Test | One `POST /recap-tests/save` (201), toast with code, row first | PASS | Test 8, code GSQNG7; pointer double-click not possible (drawer off-screen in the hidden pane) |
| EXM-213 | Copy code | Click the code chip | Toast "Code copied" | BLOCKED (clipboard needs a focused window) | Fallback toast "Could not copy / The code is GSQNG7." seen |
| EXM-214 | Preview: timer expiry | Preview, wait 5 s | "Time is up", 0/8, 2 not attempted | PASS | |
| EXM-215 | Preview: answer and score | Run again; Q1 right, Q2 wrong, Finish | 3 / 8 (38%), right +4, wrong −1, "nothing was recorded" | PASS | |
| EXM-216 | Edit prefill | Edit | All fields, options and answers prefilled; Escape with no change closes without a prompt | PASS | |
| EXM-217 | Edit and save | Change title, scoring +1/0/0, untick Timed, Save Changes | Row: new title, "Not timed", max marks 2 | PASS | DB row checked (`timed=0`, `plus1_zero`) |
| EXM-218 | Delete: cancel then confirm | Delete > Cancel; Delete > Delete | Stays; then removed with toast | PASS | Confirm run on a throwaway test (id 9) |
| EXM-219 | Server validation | `POST /recap-tests/save` with bad title, timer 3 s, bad scheme, 1 option, bad answer | 422 with field errors | PASS | 5 field errors returned |
| EXM-220 | Generate / review / publish | Look for these steps | Present | NOT RUN (not offered) | A recap test is written by hand and is live as soon as it is saved; there is no generation from content and no draft/publish state |
| EXM-221 | Table sorting | Click headers | Sortable | NOT RUN (not offered) | No sortable column on this table |

## Workflows

### 1. Test series: create, edit, add exams, deactivate

1. Open Test Series > Create Test Series. Drawer opens with the 33 active exams. There is no name field, so a series cannot be called "QA Test Series ..."; it is identified as `Series #60035`.
2. Select `Demo Practice Paper 1` (set Free + multiple attempts) and `Demo Practice Paper 3` (Premium) > Create. Toast with the display key; row appears first. DB: `exam_series_config` 60035 with both entries.
3. Edit Series > add `Demo Practice Paper 5` > Update. Row shows 3 exams, 1 Free / 2 Premium.
4. After publishing the QA exam (workflow 2), Edit Series > add `QA Exam Wizard E2E (edited)` as Free > Update. Row shows 4 exams, 2 Free / 2 Premium.
5. Deactivate from the kebab (confirm) > INACTIVE; Activate > ACTIVE; then set Inactive through the drawer's status select. Final state: inactive.
6. A second series (60034), created by the double-submit test, was deleted through the UI.

### 2. Exam: wizard end to end, edit, publish, find

1. Exam Listing > Create New Exam. Step 1: title `QA Exam Wizard E2E`, brief, terms, challenge off.
2. Step 2: sections QA Biology (10 min / 3), QA Chemistry (15 / 2), QA Physics (5 / 2); reordered, edited, one removed.
3. Step 3: Biology picked by hand from the bank (including unverified #2500), Chemistry by Random Select, Physics by hand. Questions can only come from the question bank; there is no manual authoring.
4. Step 4: summary 3 sections / 30 min / 7 questions / 28 marks; preview walked through all 7 questions.
5. Publish: "Unverified Questions" dialog > Cancel (nothing saved) > Publish Anyway. Exam 50095 created as ACTIVE. "Save as draft" and schedule/visibility do not exist.
6. Reopen with Edit Exam: prefilled. Changed the title, turned section switching off, swapped #2500 for #1003, Save Changes. Listing shows `QA Exam Wizard E2E (edited)`.
7. Found in the listing by title, by display key, under Active and (correctly) not under Inactive; duplicated (copy inactive), copy deleted.

### 3. Quiz: create, edit, publish/unpublish, delete

1. Quiz Listing > Create Quiz. Selected `Demo People Question Bundle (Demo)` (4 questions), removed one, uploaded one custom image question (answer B, Easy). Only image MCQ custom questions exist.
2. Configure: title `QA Quiz E2E`, 15 min, custom 2 marks, 28-30 Nov, multiple attempts, batch Demo IAT 2027 - Morning A.
3. Publish > confirm. Quiz 16 created (`YDXPXA4S`), custom question saved as practice question 1636 in a new bundle "QA Quiz E2E — custom questions". No warning although 3 of the 4 questions are unverified.
4. Edit, unpublish and delete could not be done: the listing offers only View Details and View Report and the API has no such routes.

### 4. Reports

1. Exam report for `Demo IAT Full Mock 1`: totals 12 / 10 / 2, average 34.7 (43.4%) recomputed and correct; per-student rows, ties ranked correctly; all five sorts, search, status / date / course / batch filters; attempt details modal; export print view with selectable columns. No rank poster on the exam report.
2. Quiz report for `Demo Weekly Quiz 1`: totals 6 / 6 / 0, average 50% correct; sorts, search, filter modal; export print view; rank poster chooser > designer > PNG download. Re-evaluation stopped at its confirmation.

### 5. Recap tests

1. New Recap Test: title, brief, +4/−1/0, timed 5 s, LaTeX on, one text question with four options, one image question (PNG uploaded).
2. Saved: code GSQNG7 issued. There is no generate / review / publish flow; saving makes it live.
3. Preview run twice (timer expiry, then scored 3/8).
4. Edited (title, +1/0/0, not timed) and saved; verified in the DB.
5. Delete confirmed on a throwaway recap test.

## Defects

### DEF-01 (Major) Quiz creation is not validated on the server, and the client lets an inverted schedule through
- Screen: `/quiz-creation`, API `POST /api/admin/quiz/create-quiz`.
- Steps: (a) in step 3 set End Date before Start Date: "Next: Preview & Publish" stays enabled. (b) `curl -X POST .../admin/quiz/create-quiz` with `{"title":"QA Quiz validation probe (safe to delete)","duration":0,"totalQuestions":0,"markingScheme":0,"scheduledStart":1796000000,"scheduledEnd":1795000000,"questionsData":[]}`.
- Expected: 422 for zero duration, no questions, zero marks, end before start; the wizard blocks an inverted window.
- Actual: HTTP 200 `{"status":"success","message":"Quiz created successfully.","uniqueID":"6V1UZTIC"}`; `quiz_config` id 17 stored with `duration=0`, `questionsData=[]`. Because quizzes cannot be edited or deleted (DEF-03) a bad quiz is permanent. Step (a) was verified in the UI only up to the enabled Next button; the inverted schedule was not published through the UI.
- Suspected: `crispr-api/app/Modules/Quiz/Controllers/AdminQuizController.php:31` passes the raw body to `QuizAdminService::create` (`Services/QuizAdminService.php:24-61`), which inserts without checks. Client: `src/pages/QuizCreationPage.jsx:197` (`isConfigValid` does not compare the dates).

### DEF-02 (Major) Quiz "unverified questions" check reads the wrong table, so unverified questions (even with no answer key) are published without warning
- Screen: `/quiz-creation` step 4.
- Steps: select `Demo People Question Bundle (Demo)`, remove #1632, publish.
- Expected: the "Unverified Questions" confirmation (step 2 itself labels #1633-#1635 "Unverified").
- Actual: published straight away (quiz 16). DB: `practice_question_bank` 1633, 1634, 1635 have `verified=0`; 1633 and 1635 have `answerValue=''`, so no student can score on them.
- Suspected: `crispr-api/app/Modules/Quiz/Services/QuizAdminService.php:33` queries `question_bank` (the exam bank) while quiz questions live in `practice_question_bank`.

### DEF-03 (Major) A quiz cannot be edited, unpublished or deleted
- Screen: `/quiz-listing`.
- Steps: open any row's kebab.
- Expected: edit, publish/unpublish and delete (the page's own description in `src/lib/legacyScreens.js` speaks of "Quiz drafts, published quizzes").
- Actual: only View Details and View Report. `app/Modules/Quiz/Routes` has no update, status or delete route; status is always `1` ("PUBLISHED"), including quizzes whose window ended. The local DB already holds leftovers nobody can remove ("gf", "ammm", five "Quiz 2 / Sample Quiz", "Sample Test", "Emulator test quiz").

### DEF-04 (Major) Exam Listing is not reachable from the sidebar
- Screen: sidebar / `/exam-listing`.
- Steps: look under Academics; open Test Series.
- Expected: an "Exams" entry (Test Series tells the user "Create an exam first").
- Actual: no entry and no link from any page; the screen opens only from Spotlight search ("Exams") or by typing the URL. Exam Creation Wizard and Exam Report hang off it.
- Suspected: `src/lib/legacyScreens.js` entry for `/exam-listing` has `group: null` (about line 703-711).

### DEF-05 (Major) Exam API accepts non-existent question IDs and the same question in two sections
- API: `POST /api/admin/exam/create-exam` (also `PUT /exams/{id}`).
- Steps: post two sections where section B holds `{"qi":1000}` (already in section A) and `{"qi":999999}`.
- Expected: 422.
- Actual: 200 "Exam created successfully." (exam 50097, deleted afterwards by QA). The wizard can produce the duplicate case because `toggleQuestion` only checks the current section (`src/pages/ExamCreationWizardPage.jsx:364-377`; this UI path is inferred from code, not clicked).
- Suspected: `crispr-api/app/Modules/Exam/Services/ExamBuilderService.php:129-142` collects the ids only for the verified check; it never checks that they exist or are unique.

### DEF-06 (Minor) Attempted exam: locked sections stay editable until Save fails
- Screen: `/exam-creation-wizard?edit=50080`.
- Steps: go to step 2 and 3, swap a question, go to step 4, Save Changes.
- Expected: section and question controls disabled, as the banner says.
- Actual: all controls work; only the final save fails: toast "Save failed: This exam has been attempted, so its sections and questions can no longer be changed. Duplicate it to make a new version." (409).
- Suspected: `sectionsLocked` (line 196) is used only for the banner (line 595).

### DEF-08 (Minor) Test series create can be submitted twice
- Screen: `/test-series-list` create drawer.
- Steps: trigger two click events on "Create Test Series" in the same tick.
- Expected: one series.
- Actual: two `POST create-exam-series`, series 60034 and 60035 with identical content. A normal mouse double-click on the Update button sent a single request, so this needs a very fast double activation.
- Suspected: `save()` guards on the `saving` state (`TestSeriesListPage.jsx:508-511`), which has not re-rendered yet; a ref would close the gap.

### DEF-09 (Minor) Quiz wizard stepper lets the user skip the Configure step
- Steps: from step 2 click stepper item 4, then Publish.
- Expected: step 3 validation applies.
- Actual: step 4 opens with defaults; Publish checks only the title. `goToStep` validates step 1 only (`QuizCreationPage.jsx:207-216`).

### DEF-11 (Minor) Quiz Details modal ignores Escape
- Screen: `/quiz-listing` > View Details. Escape does nothing; X and CLOSE work. Other drawers in this area close on Escape.

### DEF-12 (Minor, inferred from code) No unsaved-changes guard in the exam and quiz wizards
- "← Back to Exams" (`ExamCreationWizardPage.jsx:592`) and "Back to Questions" (`QuizCreationPage.jsx:353`) navigate at once; a half-built exam or quiz is lost without a prompt. Not clicked during the run. "Back to Questions" also leads to `/practice-questions` rather than back to Quiz Listing.

### DEF-13 (Minor, scope gap) Authoring options expected by the workflow are missing
- Exam wizard: no "save as draft" (Publish creates an ACTIVE exam), no schedule or visibility, marking scheme fixed at +4/−1, no way to write a question in the wizard.
- Quiz wizard: custom questions are always image MCQ single-correct A-D (`QuizCreationPage.jsx:268-276`); `challengeQuestionAllowed: 1` and `terms: ''` are hard-coded in the payload (lines 299-303).
- Recap tests: no generate / review / publish steps.
- Recorded so the owner can confirm these are intended for version 1.

### DEF-14 (Minor) Exam wizard section handling
- Duplicate section names are accepted; ✕ removes a section (and its picked questions) with no confirmation.

### DEF-15 (Minor) Exam report date filter accepts To earlier than From
- Shows "No Results Found" with no hint that the range is inverted.

### DEF-17 (Minor) Test series editor exposes only part of what the API stores
- No name/description for a series; `reAttemptPeriod` and `solutionAccessType` cannot be set (always sent as 0, `TestSeriesListPage.jsx:493-499`). A series outside the catalog is listed as "Not in the catalog", so several look alike (five rows read "IAT Mock Test - 1, IAT Mock Test - 2, IAT Mock Test - 3").

### DEF-18 (Minor) Quiz wizard small issues
- A bundle question removed in step 2 cannot be restored, even by reselecting the bundle (`removedQuestionIds` is never cleared).
- Custom marks `2.7` is accepted and silently floored to 2 (`Math.floor`, line 193).
- Step 2 lists bundle questions by ID and metadata only; the question itself cannot be seen before publishing.

### DEF-19 (Minor, inferred from code) Quiz default dates use UTC
- `QuizCreationPage.jsx:85-86` builds the default start/end dates with `toISOString()`, so between 00:00 and 05:30 IST the default start date is yesterday. Not reproduced (run in the evening).

### DEF-20 (Cosmetic) Legacy quiz schedule shown as 1 Jan 1970
- Quizzes 4, 7, 8 have `scheduledStart=1`, `scheduledEnd=2`; the listing prints "1 Jan 1970 5:30 am" instead of "Not set" (`QuizListingPage.jsx:19-22`).
- Status on 17 December 2026: fixed. A schedule value before the year 2000 (0, 1, 2) counts as not set wherever the console reads a quiz schedule (`quizApi.js` `realEpoch`, Batch Detail "Schedule not set"). Quizzes 4, 7, 8 are open to all students with no batch, so the listing now shows "Open to all students" and Quiz Details "Open: —"; no 1970 date appears on `/quiz-listing` (checked in the browser).

### DEF-21 (Cosmetic) Wording
- Series drawer: "1 sections".
- Unverified dialog: "2500 are not verified questions. Publish the exam anyway?" for a single question.
- Quiz Details: time printed as "12:48 Pm".
- Quiz Creation header says "question batches" while the page calls them bundles.

### DEF-22 (Cosmetic) Exam listing empty state keeps the pager
- With no match the table shows "No exams found" and still renders "Showing 0 to 0 of 0 exams", page 1, Previous/Next.

### DEF-23 (Cosmetic) Export is labelled "PDF" but opens the browser print dialog; in-progress attempts are included
- Both reports open an HTML print view (`window.open` + `window.print`). On the exam report the list includes in-progress students with "-" for rank and score.

Numbers DEF-07, DEF-10 and DEF-16 are unused.

## Demo / mock / placeholder findings

- `src/pages/ExamCreationWizardPage.jsx`: **no hard-coded, sample or mock data.** Every list comes from the API (`listAllQuestions`, `getExam`, `createExam`, `updateExam`). The flagged words come from input placeholders only: `"e.g. IAT Mock Test - 1"` (line 613) and `"e.g. Physics"` (line 522). Fixed values: marks +4/−1 imported from `examApi.js` (shown as non-editable text), `LEVELS = Easy/Medium/Hard`, new-section defaults 30 min / 10 questions, `markingSchemeOverall: 1` and `image: ''` on create.
- `src/pages/QuizCreationPage.jsx`: **no hard-coded, sample or mock data.** Bundles, bundle questions and batches come from the API. Flagged words come from the placeholder `"e.g., NEET Mock Test 2024"` (line 532) and `"e.g., 180"`. Fixed values: default duration 180, default window today 09:00 to tomorrow 18:00, marking presets 4 / 1 / custom (default 2), and in the publish payload `challengeQuestionAllowed: 1`, `terms: ''`, custom questions as `MCQ / SINGLE_CORRECT / IMAGE`.
- No "coming soon" text, dead buttons or invented fallback data were seen on any of the eight screens; failed loads show an error state with Retry.
- `src/lib/legacyScreens.js` summary for Quizzes mentions "Quiz drafts"; drafts do not exist.
- Seed data: `Demo Grand Mock 1` (exam 50094, display key `DEMO-BATCH-MOCK-1`) has 25 questions and 1 section but empty `sectionsData`, so it shows Max Marks 0, an empty Sections cell, and a report with scores of 36-92 but "-" percentages. It is a seeding inconsistency (batch-page seeder), not a UI fault; the UI stays stable.
- Seed data: bank question #1000 is filed under Biology with chapter "Chapter 2: Structure of Atom".
- Non-demo leftovers in the local DB that would look wrong in production if this database were promoted: quizzes "gf", "ammm", "Quiz 2 / Sample Quiz" (five), "Sample Test", "Emulator test quiz"; five exams all named "IAT Mock Test - 11"; five identical uncatalogued series (60003-60007); recap test "Hello".

## Data created

Left in the database:
- Test series **60035** (inactive, not in the catalog): Demo Practice Paper 1 (Free, multi-attempt), Demo Practice Paper 3, Demo Practice Paper 5, QA Exam Wizard E2E (edited) (Free).
- Exam **50095** `QA Exam Wizard E2E (edited)` (active, 3 sections, 7 questions, in series 60035).
- Quiz **16** `QA Quiz E2E` (unique ID YDXPXA4S, limited to batch 41 Demo IAT 2027 - Morning A, window 28-30 Nov 2026). Cannot be removed through the product.
- Quiz **17** `QA Quiz validation probe (safe to delete)` (unique ID 6V1UZTIC, no questions, window already inverted). Cannot be removed through the product.
- Practice question bundle **11** `QA Quiz E2E — custom questions` with practice question **1636** (image on Bunny test storage).
- Recap test **8** `QA Recap Test E2E (edited)` (code GSQNG7), with one image at `test-crispr-learn.b-cdn.net/recap-tests/…`.

Created and removed (soft-deleted rows remain): test series 60034, exams 50096 (duplicate) and 50097 (`QA dup probe`), recap test 9 (`QA Recap delete-me`).

Demo rows touched and restored: exam 50088 `Demo Practice Paper 3` was made inactive and active again. Demo exams 50086, 50088 and 50090 now also belong to QA series 60035 (their "series count" is one higher). No demo attempt, score or quiz was changed.
