# QA: Courses and Learning Content

Run on 2026-11-28 against the real local backend (`http://127.0.0.1:3004`, database `crispr_learning`) through the running dev server at `http://127.0.0.1:5173`, signed in as super admin.
Screens covered: `/courses-list`, `/course-management`, `/course-view`, `/syllabus`, `/video-content`, `/bunny-admin`, `/class-notes`, `/ebooks`, `/question-bank`, `/practice-questions`.
Totals: 211 cases. PASS 164, FAIL 32, BLOCKED 0, NOT RUN 15. Defects: 1 Blocker, 5 Major, 11 Minor, 1 Cosmetic (grouped).
How it was driven: the browser pane was a background tab for the whole run, so most clicks and typing were dispatched from page script (native value setter plus `input` events, `element.click()`); real pointer and key input was used for a handful of steps (noted as "real click" / "real key"). File pickers were fed `File` objects built in the page. Database checks were read-only `tinker` SELECTs.
Two things needed help from outside the UI and are called out where they matter: a catalog item `QACRS1128` and two Question Bank rows were created through the API (the console has no screen for the second), and the Practice Questions upload needed a `requestAnimationFrame` shim because a background tab never fires it.

## Re-test, 2 December 2026

Verdict: almost everything that failed on 28 November now works. All 32 FAIL cases were re-run in the browser on `http://127.0.0.1:5173` against the local API, with real keys and clicks for the Escape, backdrop, Cancel and chapter-picker steps. Re-run 32, now PASS 29, still FAIL 2 (CRS-065, CRS-130), BLOCKED 0, N/A (owner decision) 1 (CRS-006, CRS-D08 "accepted as is"), not re-run 0. eBook PDF upload is refused on this server on purpose (no private storage zone): the refusal is clear in the console (banner on the page and in the drawer, Upload PDF disabled, public links refused) and in the API (503 `ebook_storage_not_configured` naming the missing settings). The eBook edit and access cases were run on a QA book row added straight to the database, because the console can no longer create one locally. The Practice Questions upload still needed the `requestAnimationFrame` shim, because the tab ran in the background.

| Case | 28 Nov | 2 Dec | Notes |
|---|---|---|---|
| CRS-003 | FAIL | PASS | Description: "Every course bundle with its catalog code, status and enrolled students…". Tab title "Crispr Pilot - Courses". |
| CRS-006 | FAIL | N/A (owner decision) | CRS-D08 was accepted as is. `searchKey=IAT` still returns 7 bundles. |
| CRS-020 | FAIL | PASS | A real Escape closed "Enrolled Students - Demo People Course (Demo)". |
| CRS-036 | FAIL | PASS | New Bundle "QA Course 1202 Dup" with code `QACRS1128` was refused: inline error and toast saying the code "is already used by the course "QA Course 1128 B"". Nothing created; `catalog.id=42` still points at 70013. A real Escape with typed input asked "Discard this new bundle?". |
| CRS-058 | FAIL | PASS | Picker tile preview uses the shared player. Library videos not on the test host show "This video is not on the video host". The QA row 31567 (linked to the test-library video) plays in an iframe from `iframe.mediadelivery.net/embed/824482/…`. |
| CRS-062 | FAIL | PASS | After a reload, the quiz reads "Demo Weekly Quiz 1" and chapter 1 still totals "1h 25m". A new material "QA Material 1202.pdf" kept its name after save and reload. The 28 Nov material still shows "Material (PDF)" (names are kept for new uploads only, as stated in the fix). |
| CRS-063 | FAIL | PASS | Cancel with an unsaved part (real click) asks "Discard unsaved changes?" (Keep editing / Discard changes). |
| CRS-065 | FAIL | FAIL | Still no rename, delete or retire for a bundle in the console (header has "Change course" and "New Bundle" only), and no API route for it. The duplicate-code refusal (CRS-036) now prevents new mistakes. |
| CRS-066 | FAIL | PASS | Empty chapter 2: "No parts added yet. Use Add Material, Add Quiz or Add Video Content below." |
| CRS-080 | FAIL | PASS | Course View, chapter 2 of QACRS1128, part "QA Video Link 1202" plays in the shared player (iframe). |
| CRS-081 | FAIL | PASS | Material parts show the file name (new upload) and an "Open file" link (CDN answers 200 `application/pdf`); the old one shows "Material (PDF)" with a working link. |
| CRS-082 | FAIL | PASS | No progress rings any more. |
| CRS-101 | FAIL | PASS | New QA syllabus 16 with an empty module: Next and the Review step both stop at "QA Segment 1202 · QA Module 1202 has no chapters. Add at least one, or remove the module." Left unpublished. |
| CRS-117 | FAIL | PASS | "No segments yet. Add the first one below."; counts read "1 module · 0 chapters". |
| CRS-127 | FAIL | PASS | View on 31567 plays (seen in a screenshot); other rows say "This video is not on the video host". |
| CRS-130 | FAIL | FAIL | Edit 31567, title changed to "…Edited", a real click on the backdrop closed the dialog without asking and dropped the edit (DB title unchanged). |
| CRS-135 | FAIL | PASS | Rows carry real Bunny thumbnail URLs. Row 31567's thumbnail loads (1080 px wide). Other rows' videos are not on the test host, so their images 404 and the placeholder shows. |
| CRS-136 | FAIL | PASS | Subjects are Biology, Chemistry, Maths, Physics. Chapters are real names, e.g. "Chemical Kinetics", "Units and Measurement". |
| CRS-143 | FAIL | PASS | Creating "Test Video" and "test video": "Could not create folder — A folder named "Test Video" already exists." Nothing created. |
| CRS-145 | FAIL | PASS | A `.txt` in the upload dialog: ""qa-notes-1202.txt" was not added: it is not a video file. Only video files (MP4, MOV, MKV, WebM and similar) can be uploaded." |
| CRS-164 | FAIL | PASS | Typed "QA Class Note 1202 !@# ok" (real keys) and the title was kept as typed, with the hint "Not allowed in a title: spaces, "!", "@", "#"… Use "QA_Class_Note_1202__ok" instead". A spaces-only title gives "Give the note a title." |
| CRS-165 | FAIL | PASS | Prep journey IAT, then syllabus "QA Syllabus 1128 Edited", then chapter search "Newton" (real typing) finds "Ch 2 QA Newton's Laws". The courses offered are the three QA bundles on that syllabus. |
| CRS-166 | FAIL | PASS | Picked with real Enter, saved as note id 4: `chapterId=2, chapterTitle="QA Newton's Laws", subject="QA Physics", syllabusId=15`, list matches. |
| CRS-174 | FAIL | PASS | Kebab > Edit has a Title field. Renamed to `QA_Class_Note_1202_Renamed`, and the list shows the new title. |
| CRS-176 | FAIL | PASS | With the only note hidden: "1 note exists but is hidden from students. Include hidden notes to see it." |
| CRS-179 | FAIL | PASS | Courses list "IAT Coaching 2026 (CR0004)", "IAT Coaching 2026 (Draft, #70001)" … "QA Course 1128 B (QACRS1128, Draft)". |
| CRS-197 | FAIL | PASS | Edit with chapters 1–1 and 1–2: "Overlaps "QA Ch A" (page 1). A page can be in one chapter only." Not saved. Same in Add Book. Pages field is read-only. |
| CRS-199 | FAIL | PASS | End date 2020-01-01: Give Book disabled, "That end date has already passed. Pick today or a later date…" (date `min` is today). API `grant-batch` with a past expiry: 422 with the same plain sentence. |
| CRS-206 | FAIL | PASS | List banner: "1 book on this page is not protected: anyone who has the PDF's link can open it…", and the row is flagged "Not protected". New PDFs cannot reach public storage: the upload is refused (503, see verdict) and a public link is refused with "Anyone who has this link can open the PDF, so it cannot be used for a book." |
| CRS-207 | FAIL | PASS | Title typed (real keys), then real Escape gives "Discard changes? This book has not been saved…". Cancel gives the same question. |
| CRS-231 | FAIL | PASS | Answer is now a choice of A–D (no free text, so "ZZ" cannot be entered). Year 1800 gives "The year must be between 1990 and 2026." and the dialog stays open. The API refuses an empty level and chapter, answer "ZZ" and year 1800 with 422 and field messages. |
| CRS-242 | FAIL | PASS | "QA Question Bundle 1202", 2-page PDF: "2 questions uploaded", toast "2 questions created". Bundle 17, questions 1645 and 1646. Their `questionOCR` was empty (OCR is best-effort; likely because the tab ran in the background, not investigated). |

Still open
- CRS-D02 (part, case CRS-065), Minor: a course bundle still cannot be renamed, deleted or retired. The five code-less "IAT Coaching 2026" drafts (70001 to 70005) and "QA Course 1128" (70012) stay in every course picker. The refusal of duplicate codes means no new orphans are made this way.
- CRS-D09 (part, case CRS-130), Minor: the Video Content edit dialog still closes on a backdrop click and drops the change without asking. Escape, the New Bundle dialog, the parts editor and the eBooks drawer are fixed.
- No new defects found.

Data created for this re-test
- Video library row 31567 "QA Video Link 1202" (Physics, Units and Measurement, Vikram Nair (Video Demo), directory 824482, key of the test-library video). Left in place: chapter 2 of QA bundle 70013 plays it.
- Bundle 70013 (`QACRS1128`): chapter 1 gained the material "QA Material 1202.pdf" (uuid f1098ac4-…, file in the test storage); chapter 2 gained the video part 31567.
- Syllabus id 16, `QA_SYLLABUS_1202` "QA Syllabus 1202", empty (no delete exists). An unpublished draft with one segment and one module stays in this browser's storage.
- Class note id 4 (uploaded, renamed, hidden, then deleted from the console; row and PDF removed).
- eBook id 2 "QA eBook 1202 (seeded for re-test)", inserted with tinker (the console cannot create one without the private zone), then deleted from the console.
- Practice bundle 17 "QA Question Bundle 1202" with questions 1645 and 1646, deleted from the console afterwards.
- Refused, nothing stored: bundle "QA Course 1202 Dup", folder "Test Video" / "test video", `qa-notes-1202.txt`, a public-link book.


### Owner decisions and changes after the re-test (2 December 2026)

| Item | Decision | Outcome |
|---|---|---|
| CRS-065 | Course bundle rename can be done | Built. A pencil next to the course name on Course Management renames the bundle (title only; code and catalog item unchanged). New endpoint `POST /admin/course/rename-bundle`. |
| CRS-130 | Add checks | Video Content Edit and Add dialogs ask "Discard changes?" on backdrop, X or Escape when something changed. |

## Second re-test, 2 December 2026

Verdict: both items still open after the first re-test now pass. Run in the built-in browser on `http://127.0.0.1:5173` against the local API, with real clicks and key presses (Escape, backdrop, X, Enter), DB read-back with tinker and two `curl` probes. Checked 2, PASS 2, still FAIL 0, BLOCKED 0, N/A (owner decision) 0. No new defects.

| Item | Before | Now | Notes |
|---|---|---|---|
| CRS-065 (CRS-D02) | FAIL | PASS | Bundle 70014: the "Rename course" pencil opens "Rename Course" ("Only the title changes. The course code and the catalog item that sells it stay as they are."). Typed a new title, real Escape asked "Discard changes? The new course title has not been saved"; Keep editing, Save gave toast "Course renamed … Its course code is unchanged." DB `course_bundle_config.title` = "QA Course 1128 NoCatalog Renamed 0212", still there after reload. An empty title is not submitted (dialog stays). Renamed back to "QA Course 1128 NoCatalog" (DB checked). API: blank title 422 `title_required`; unknown id `not_found`. |
| CRS-130 (CRS-D09) | FAIL | PASS | Video 31567, Edit, title changed to "… Edited": a real backdrop click, the X and a real Escape each asked "Discard changes? Your changes to this video have not been saved." Keep editing kept the text; Discard closed it; DB `titleName` unchanged. Add New with a typed title: Escape and backdrop both ask; a click outside the confirm keeps editing. Add New with nothing typed closes on a backdrop click without asking. Nothing created. |

Still open
- None in this area. No new defects.

Data created
- None kept. Bundle 70014 was renamed and renamed back to its original title. No video row was added (the typed "QA Unsaved 0212" was discarded).

## Test cases

### Courses List (`/courses-list`)

| ID | Test case | Steps | Expected | Result | Notes |
|----|-----------|-------|----------|--------|-------|
| CRS-001 | Page loads | Open `/courses-list` | Title, description, table of bundles, no console error, API 200 | PASS | `GET /admin/course/list-bundles?page=1&size=10&sortBy=name&sortOrder=ASC` 200. Rows match the API. |
| CRS-002 | Header action | Look at the header | One action shown as a plain button "Create New Course" | PASS | Navigates to `/course-management`. |
| CRS-003 | Header copy | Read the description | Describes the screen to staff | FAIL | Reads "…without changing the legacy workflow." Migration wording. Browser tab title is "VegaPilot React Migration" on every screen. See CRS-D18. |
| CRS-004 | Search by name | Type "Demo People" | Only matching bundles, count updates | PASS | 1 row, "Showing 1 to 1 of 1 courses". |
| CRS-005 | Search by code | Type "CR0005" | The bundle sold under that code | PASS | |
| CRS-006 | Search by category | Type "IAT" (every bundle's category) | All bundles, as the placeholder says "name, ID, or category" | FAIL | 7 of 8 returned; "Demo People Course (Demo)" (category IAT) is missing. "Biology" (a module) returns 0. API matches title and code only. CRS-D08. |
| CRS-007 | Search with no match | Type "zzzqqq" | Empty state | PASS | "No courses found / Try adjusting your search criteria", "Showing 0 to 0 of 0". |
| CRS-008 | Sort by Course ID | Click the column twice | ASC then DESC | PASS | Code-less bundles sort first ASC, last DESC. |
| CRS-009 | Sort by Status | Click twice | Active first, then Draft first | PASS | |
| CRS-010 | Sort by Course Name | Click | Alphabetical | PASS | |
| CRS-011 | Pagination | With 11 bundles, click page 2 | Page 2 shows the 11th, info line updates, Previous disabled on page 1 | PASS | "Showing 11 to 11 of 11 courses". |
| CRS-012 | Page size | Open "Show 10", pick "Show 20" | Options 10/20/50/200; all 11 on one page | PASS | |
| CRS-013 | Row menu, course with a code | Open the kebab on DEMOPPL1 | View Course Content, Course Performance, Move as Draft | PASS | Only one menu open at a time; closes on outside click. |
| CRS-014 | Row menu, course without a catalog item | Open the kebab on a code-less Draft | Status change disabled with a reason; no Course Performance | PASS | Tooltip "This course has no catalog item yet. Add it to the Catalog to change its status." Students column shows "—". |
| CRS-015 | View enrolled students | Click "View Students" on DEMOPPL1 | Modal lists students, 5 per page, from the API | PASS | 18 students, `get-course-enrollments?course=DEMOPPL1&page=1&size=5`. |
| CRS-016 | Students search | Type "Asha", then "zzzz" | One match; then "No Students Found" | PASS | |
| CRS-017 | Students pagination and sort | Page 2; sort by name, email, enrollment date | Server-side page and sort | PASS | Requests carry `sortBy=name|email|enrollmentDate`. |
| CRS-018 | Students empty state | Open "View Students" on a course nobody is enrolled in (QA Course 1128 B) | "No Students Enrolled" | PASS | |
| CRS-019 | Student row opens the profile | Click a student row | New tab at `/candidate-detail` with the student stored for it | PASS | `window.open` intercepted: `/candidate-detail`, `_blank`; `localStorage.selectedStudent` written. The target page itself was not opened (other area). |
| CRS-020 | Close students modal | X, backdrop click, Escape (real key) | All three close it | FAIL | X and backdrop close. Escape does nothing. CRS-D09. |
| CRS-021 | Move as Draft: cancel | Kebab > Move as Draft > Cancel | Nothing changes | PASS | Confirm text names the course and catalog code. |
| CRS-022 | Move as Draft: confirm | Kebab > Move as Draft > Confirm | Toast, badge Draft, catalog item switched off | PASS | `POST /admin/catalog/update?id=30` 200. Row turned DRAFT; menu then offers "Enable the Course". |
| CRS-023 | Enable the Course | Kebab > Enable the Course > Confirm | Badge Active, catalog status 1 | PASS | DB: `catalog.code='DEMOPPL1'` status 1 afterwards. |
| CRS-024 | Double submit on Confirm | Click Confirm twice | One request | PASS | Two clicks 60 ms apart on other screens sent one request. Two clicks in the same script tick sent two (`catalog/update` twice, two toasts); a person cannot click that fast, so recorded as a note only. |
| CRS-025 | View Course Content link | Kebab > View Course Content on QA Course 1128 B | Opens `/course-view` on that bundle | PASS | `?courseCode=QACRS1128&bundleId=70013&segment=1&module=1&chapter=1&part=0`. |
| CRS-026 | Course Performance link | Kebab > Course Performance | Opens `/batch-performance?courseCode=…` | NOT RUN (target screen belongs to another area; link read in code only) | |
| CRS-027 | Loading and error states | Break the API and reload | Skeleton rows, then "Could not load courses" with Retry | NOT RUN (backend is shared by other testers and could not be stopped) | Code path present (`CoursesListPage.jsx:428`). |

### Course Management (`/course-management`)

| ID | Test case | Steps | Expected | Result | Notes |
|----|-----------|-------|----------|--------|-------|
| CRS-030 | Page loads | Open `/course-management` | First bundle opens, URL gets `?course=` | PASS | Opened DEMOPPL1; `list-bundles?page=1&size=100` and `get-content?id=70011` 200. Header shows the course name, module/chapter counts and code; one action "New Bundle". |
| CRS-031 | New Bundle: required fields | Open the modal, leave fields empty or whitespace | Create button disabled | PASS | Disabled until title, code and syllabus are all set; whitespace-only title and code keep it disabled. |
| CRS-032 | New Bundle: syllabus picker | Open the syllabus dropdown | Lists every syllabus from the API | PASS | 8 syllabuses, later 9 with the QA one. |
| CRS-033 | New Bundle: close | Cancel, X, backdrop | Close and reset the form | PASS | Reopening shows empty fields. Backdrop click also throws typed values away without asking (part of CRS-D09). |
| CRS-034 | New Bundle: Escape | Press Escape in the modal | Closes | NOT RUN (only a synthetic key event was sent here; it did not close. Real Escape was checked on three other dialogs, see CRS-020, CRS-169, CRS-207) | |
| CRS-035 | Create a bundle on a code that has a catalog item | Title "QA Course 1128", code `QACRS1128`, syllabus "QA Syllabus 1128" > Create | Success toast, bundle opens, catalog item points at it | PASS | `POST /admin/course/create-bundle` 200, bundle 70012, 3 modules, 8 chapters, all chapters off. |
| CRS-036 | Create a second bundle on the same code | Title "QA Course 1128 B", same code > Create | Refused or a clear warning that the code already sells another course | FAIL | Same success toast. The catalog item was silently moved: `catalog.id=42 fk_id_course_bundle` 70012 → 70013; "QA Course 1128" became a code-less Draft with no way back in the console. CRS-D02. |
| CRS-037 | Create a bundle on an unknown code | Title "QA Course 1128 NoCatalog", code `QANOCAT1128` | Created as a draft with an explanation | PASS | Info toast "Created as a draft — No catalog item has the code…", URL `?course=70014`. |
| CRS-038 | Course switcher | Click the arrow by the title; search "QA"; pick one | Filters the list, marks drafts and codes, opens the pick | PASS | "No bundles match "zzzz"" for no match. |
| CRS-039 | Deep link to a missing course | Open `?course=NOPE999` | Error toast and a fallback | PASS | "Course not found — No course matches "NOPE999"." and the first bundle opens. |
| CRS-040 | Deep link to a missing module | Open `?course=QACRS1128&module=9-9` | Error toast, modules list | PASS | "Module not found". |
| CRS-041 | Expand a module | Click a module header | Table of chapters with parts, hours, teacher, status | PASS | |
| CRS-042 | Modify Chapters | Click "Modify Chapters" (real click) | Chapter cards for the module, URL `&module=1-1` | PASS | |
| CRS-043 | Switch a chapter on | Click the "Inactive" badge | Becomes Active, toast | PASS | `toggle-content` 200; DB `enableConfig` `1_1_1: true`. |
| CRS-044 | Switch a chapter off | Click the "Active" badge | Becomes Inactive, toast | PASS | |
| CRS-045 | Assign instructor before parts exist | Click "Instructor / Click to assign", pick one, Assign | Either blocked up front or a clear message | PASS | Server refusal shown: "Save this chapter's parts first, then assign its instructor." The modal lets the attempt through first. |
| CRS-046 | Instructor search | Search by name, by subject, no match | Filters the cards | PASS | "Vikram" 1 result, "Physics" 9, "zzzz" empty text. |
| CRS-047 | Assign instructor | After saving parts: pick "Vikram Nair (Video Demo)" > Assign Instructor | Toast, card shows the teacher | PASS | "Instructor changed to Vikram Nair (Video Demo)"; DB `chapter_config.fk_id_instructor_portfolio=1062`. Assign is disabled until one is picked. |
| CRS-048 | Instructor profile | Click the assigned teacher | Profile modal with a "Change Instructor" button | PASS | |
| CRS-049 | Open the parts editor | Click Edit on a chapter | Editor with Save disabled and "No changes yet" | PASS | URL `&chapter=1`. |
| CRS-050 | Add material: wrong type | Choose a `.txt` | Refused with a message | PASS | "File not allowed — A material must be a PDF, JPG, PNG or WEBP file." |
| CRS-051 | Add material: PDF | Choose a small PDF | Uploaded, listed as part 1, "Unsaved changes" | PASS | `upload-material` returned a uuid; toast says to save the chapter. |
| CRS-052 | Add material: image | Choose a PNG | Uploaded and listed | PASS | |
| CRS-053 | Add material: over 25 MB | Choose a 26 MB file | "File too large" | NOT RUN (no large upload was pushed to the shared test storage) | |
| CRS-054 | Link a quiz | Add Quiz > search "Demo Weekly" > select > Link Quiz | Added as a QUIZ part; Link disabled until one is selected | PASS | |
| CRS-055 | Quiz already linked | Reopen Add Quiz | The linked quiz is disabled | PASS | Row title "Already in this chapter", radio disabled. |
| CRS-056 | Link a recap test | Add Quiz > Recap Tests > select > Link Recap Test | Added as a RECAP TEST part | PASS | Saved as `{"o":3,"t":"R"}`, sharing the number of the part before it, as the client comment describes. |
| CRS-057 | Add video content | Add Video Content > search "Demo Photosynthesis" > + | Tile toggles on, footer count goes up; toggling again removes it | PASS | Library shows "the first 100 of 1523 videos" with search. |
| CRS-058 | Video preview from the picker | Click a tile | Plays or previews the video | FAIL | Modal shows "Video preview is not available here yet". Same placeholder in the chapter's video modal. CRS-D06. |
| CRS-059 | Reorder parts | Drag the last part to the top | Order changes, numbers renumber | PASS | Driven with dispatched drag events (with a pause between them). |
| CRS-060 | Remove a part | Click Remove on a part | Removed, list renumbers | PASS | The uploaded file of a removed material stays in storage (noted in CRS-D17). |
| CRS-061 | Save parts | Click "Save changes" | Toast, back to the chapter list, counts updated | PASS | `save-chapter-config` 200; DB `partsConfig` = V 31554, M uuid, Q DEMO-BATCH-QUIZ-1, R 2SS88N. Two clicks 60 ms apart sent one request. |
| CRS-062 | Parts after a reload | Reload the module page and expand the chapter | Same parts with the same names and totals | FAIL | Material shows "Material (PDF)" instead of "QA Material 1128.pdf", quiz shows "Quiz DEMO-BATCH-QUIZ-1"; chapter total went from "1h 25m" (right after saving) to "25m". CRS-D07. |
| CRS-063 | Cancel with unsaved changes | Edit, remove a part, Cancel | Asks before discarding | FAIL | Discards at once with no question. The change itself is correctly not saved. CRS-D09. |
| CRS-064 | Second module, second segment | Open QA Biology (segment 2), switch chapter 1 on, add a PDF, save | Saved under segment 2 | PASS | DB row segment 2, module 1, chapter 8. |
| CRS-065 | Edit or delete a bundle | Look for rename, delete or deactivate on the bundle | Some way to rename or retire a bundle | FAIL | None exists. Title and code cannot be changed and a bundle cannot be removed, so mistakes (see CRS-036) stay in every picker. Local data already has five code-less "IAT Coaching 2026" drafts. Part of CRS-D02. |
| CRS-066 | Hint text in an empty editor | Open a chapter with no parts | Hint matches the screen | FAIL | Says 'Select parts from the "Add More Parts" section below'; no section has that name. CRS-D18. |

### Course View (`/course-view`)

| ID | Test case | Steps | Expected | Result | Notes |
|----|-----------|-------|----------|--------|-------|
| CRS-070 | Open from Courses List | Use "View Course Content" | Course title, segment/module/chapter pickers, parts list | PASS | "QACRS1128: QA Course 1128 B — Read-only view of the course as it is built." |
| CRS-071 | Parts list matches Course Management | Compare with what was saved | Same parts in the same order | PASS | Video, material, quiz, recap in the saved order. |
| CRS-072 | Part navigation | Click a part; Next; Previous | Selection and `&part=` change; ends disable the buttons | PASS | |
| CRS-073 | Chapter picker | Open the Chapter dropdown | Lists chapters, marks inactive ones | PASS | "QA Work and Energy (inactive)". |
| CRS-074 | Chapter with no content | Pick an active chapter with no parts | Empty state | PASS | "No Content Added". |
| CRS-075 | Module and segment pickers | Pick another module, then another segment | First chapter of the pick loads | PASS | |
| CRS-076 | Select Course modal | Click "Select Course"; search; page 2; pick a row | Table of bundles with code, modules, category, status; pick opens it | PASS | 11 entries, 10 per page. |
| CRS-077 | Unknown course code | Open `?courseCode=NOPE999` | Clear message | PASS | "No course is sold under the code "NOPE999"." |
| CRS-078 | Unknown bundle id | Open `?bundleId=999999` | Error with Retry | PASS | "Could not load this course — Bundle not found". |
| CRS-079 | No course in the URL | Open `/course-view` | Prompt to select a course | PASS | |
| CRS-080 | View a video part | Select a VIDEO part | Video plays or previews | FAIL | A camera emoji box with the tooltip "Video preview is not available here yet". CRS-D06. |
| CRS-081 | View a material part | Select a MATERIAL part | Name of the file and a way to open it | FAIL | Title is "Material <uuid>"; no link to the file at all. CRS-D07. |
| CRS-082 | Progress markers | Look at the ring beside each part | Mean something in an admin preview | FAIL | Hard-coded by type: videos "in progress", everything else "completed" (`CourseViewPage.jsx:415`). Listed under mock findings; CRS-D18. |

### Syllabus (`/syllabus`)

| ID | Test case | Steps | Expected | Result | Notes |
|----|-----------|-------|----------|--------|-------|
| CRS-090 | Page loads | Open `/syllabus` | First syllabus, five-step wizard, usage counts | PASS | "IAT 2026 - Complete Syllabus · 110 chapters · used by 7 courses". |
| CRS-091 | New syllabus: code suggestion | Click "New Syllabus" (real click), type a name | Code suggested from the name | PASS | "QA Syllabus 1128" → `QA_SYLLABUS_1128`. Create disabled when the type is empty. |
| CRS-092 | New syllabus: duplicate code | Use `IAT_SYLLABUS` | Field error | PASS | 409, "This code is already taken." |
| CRS-093 | New syllabus: bad characters | Use "QA bad code!" | Field error | PASS | 422, "The code may only contain letters, numbers, dashes and underscores." |
| CRS-094 | New syllabus: create empty | Pick "An empty syllabus" > Create | Created, opens, toast | PASS | 201, id 15, URL `?id=QA_SYLLABUS_1128`. |
| CRS-095 | Step validation: segments | Next with no segments | Blocked with a reason | PASS | "Add at least one segment." |
| CRS-096 | Add, rename, reorder segments | Add three; move up/down; rename | Order and names change; blank name cannot be added | PASS | |
| CRS-097 | Duplicate segment name | Add a second "QA Segment One", Next | Blocked | PASS | "Segment names must be unique." (the duplicate can be added, the step refuses to continue). |
| CRS-098 | Remove a segment | Remove an empty one; remove one with a module | Empty goes at once; one with content asks first | PASS | Confirm "Remove … with its 1 modules and 0 chapters?"; Cancel keeps it. |
| CRS-099 | Step validation: modules | Next with no modules | Blocked | PASS | "QA Segment One has no modules." per segment. |
| CRS-100 | Add modules | Add modules to each segment | Listed with initials and counts | PASS | |
| CRS-101 | Step validation: chapters | Next with modules that have no chapters | Blocked or warned | FAIL | Goes straight to Review and publishes; a bundle built on it then shows modules with nothing in them. CRS-D15. |
| CRS-102 | Add chapters one at a time | Type a title, Add | Listed with a "new" badge | PASS | |
| CRS-103 | Paste a list of chapters | Paste numbered lines with blanks | One chapter per line, numbering stripped | PASS | "Add 3 chapters" from 5 lines. |
| CRS-104 | Reorder, rename, remove chapters | Move up; rename; remove a new one | Works; new chapters go without a confirm | PASS | |
| CRS-105 | Blank chapter title | Clear a title, Next | Blocked | PASS | "…has a chapter without a title." |
| CRS-106 | Review step | Open Review | Counts of added, renamed, moved, removed and the tree | PASS | "8 added"; later "1 added 1 renamed 1 removed". |
| CRS-107 | Draft kept in the browser | Reload before publishing | Draft restored with a banner | PASS | "Restored your unpublished draft from 28/11/2026, 22:14:04." |
| CRS-108 | Download JSON | Click "Download JSON" | A JSON file | PASS | Anchor download `QA_SYLLABUS_1128.json` (blob) intercepted. |
| CRS-109 | Publish | Publish > Cancel; Publish > Publish | Cancel does nothing; publish saves | PASS | DB `syllabus.id=15` tree matches; "No changes to publish." afterwards. |
| CRS-110 | Chapter in use cannot be removed | After a bundle uses a chapter, open Chapters | Remove disabled with the reason | PASS | Badge "in use", tooltip "switched on in 1 course · has content in 1 course — can't be removed". |
| CRS-111 | Remove an unused published chapter | Remove it and publish | Confirm, then gone; bundles follow | PASS | Bundles' `enableConfig` lost `1_1_3` and gained `1_1_10: false` on all three QA bundles. |
| CRS-112 | Rename the syllabus | Details > change the name > publish | Name saved; blank name blocked | PASS | "Syllabus name is required."; DB label "QA Syllabus 1128 Edited". Code is read-only. |
| CRS-113 | Discard changes | Edit, "Discard changes" > Discard | Draft thrown away | PASS | |
| CRS-114 | Switch syllabus | Use "Syllabus to edit" | Other syllabus opens, URL changes | PASS | |
| CRS-115 | Unknown syllabus in the URL | Open `?id=NOPE_XYZ` | Message and a fallback | PASS | "Syllabus not found … Showing another one instead." |
| CRS-116 | Server refusals | PUT with a stale `lastUpdatedAt`; PUT removing in-use chapters | 409 `syllabus_changed`; 409 `chapter_in_use` with the list | PASS | Checked with curl against syllabus 15 (both refused, nothing changed). The two dialogs the page shows for them were not opened. |
| CRS-117 | Empty-state wording | Open Segments with none | Says there are no segments | FAIL | "No classes yet." Also "1 modules". CRS-D18. |
| CRS-118 | Delete a syllabus | Look for a delete action | — | NOT RUN (no delete exists in the console or the API) | The QA syllabus stays. |

### Video Content (`/video-content`)

| ID | Test case | Steps | Expected | Result | Notes |
|----|-----------|-------|----------|--------|-------|
| CRS-120 | Page loads | Open `/video-content` | Library list from the API | PASS | 1523 videos; `list-videos` and `list-videos-metadata` 200. One header action "Add New". |
| CRS-121 | Search by title and by id | "Demo", then "31552" | Matches | PASS | 14 demo videos over two pages; id finds one. |
| CRS-122 | No match | "zzzzqq" | Empty state | PASS | "No videos found matching your filters." |
| CRS-123 | Filters | Subject "Physics", then an instructor, then a chapter | Each narrows the list | PASS | 7, 7, 3. |
| CRS-124 | Sort | Title, Duration (both ways) | Server-side order | PASS | |
| CRS-125 | Pagination | Page 2 of the "Demo" search | Rows 11 to 14 | PASS | |
| CRS-126 | Copy key | Click the copy icon | Key on the clipboard, toast | PASS | Clipboard write intercepted. |
| CRS-127 | View | Kebab > View | Details of the video and a preview | FAIL | Details are right; the player area says "Preview is not available here yet". CRS-D06. |
| CRS-128 | Edit: validation | Clear the title; module 0; negative duration | Save disabled | PASS | |
| CRS-129 | Edit: save | Change title and duration, Save | Toast, row updated | PASS | DB `video_content_library.videoId=31557`; restored to "Demo Short Clip", 180 s afterwards. |
| CRS-130 | Edit: close by backdrop | Change a field, click outside | Asks or keeps the dialog | FAIL | Closes and drops the edit. CRS-D09. |
| CRS-131 | Delete a video a chapter plays | Kebab > Delete on "Demo In Use - Cell Structure" | Refused with a reason | PASS | "This video is part of 1 course chapter. Remove it from the chapter first." |
| CRS-132 | Delete a free video | Delete "Demo Free To Delete 1": Cancel, then Delete | Cancel keeps it; Delete removes it | PASS | DB `deleted=1`. |
| CRS-133 | Add New: required fields | Open the form, fill step by step | Save disabled until every starred field of every row is set | PASS | An added empty row disables Save; Remove Row re-enables it. |
| CRS-134 | Add New: save | Module 2, chapter 1, instructor, directory `qa-test`, source key of the uploaded Bunny video, title "QA Video Link 1128", code 991128, 2 s | Row created | PASS | Video 31565; found by search, then deleted again from the menu. The directory and key are typed by hand and are not checked against the video host. |
| CRS-135 | Thumbnails | Look at the Thumbnail column | Thumbnail of each video | FAIL | Every row shows the placeholder icon, including the video just uploaded to the test library (Bunny Admin shows its thumbnail). CRS-D16. |
| CRS-136 | Subject and chapter names | Open the Subject filter | Real subject names | FAIL | "Biology, Physics, Chemistry, Mathematics, Computer Science, English, History, Geography, Module 9 … Module 32"; chapters are "Chapter 1 … 4". Hard-coded in the API. CRS-D16. |

### Bunny Admin (`/bunny-admin`)

| ID | Test case | Steps | Expected | Result | Notes |
|----|-----------|-------|----------|--------|-------|
| CRS-140 | Page loads | Open `/bunny-admin` | Stats, folders, videos from the video host | PASS | 1 video, 1 folder ("Test Video", not touched). Empty library is expected today. |
| CRS-141 | Create folder | + > "QA Folder 1128" > Create Folder | Folder appears, stat goes up | PASS | Blank and whitespace names keep Create disabled; Cancel closes. |
| CRS-142 | Rename folder | Pencil > new name | Renamed | PASS | Prompt is pre-filled. |
| CRS-143 | Duplicate folder name | Create a folder with an existing name | Refused or warned | FAIL | Created; two folders with the same name sit side by side. CRS-D12. |
| CRS-144 | Folder search and select | Search "QA"; click a folder | Filters; shows that folder's videos | PASS | "This folder has no videos yet." |
| CRS-145 | Upload: wrong file type | Choose a `.txt` in the upload dialog | Message | FAIL | Ignored without a word. CRS-D12. |
| CRS-146 | Upload a small video | Choose a 3 KB MP4 > "Upload 1 File" | Progress, "Uploaded", video listed as processing then ready | PASS | `POST /admin/video-hosting/uploads` 200; card went "Processing 0%" then 0:02. Folder defaults to the open one. |
| CRS-147 | Delete a non-empty folder | Look at its trash button | Disabled with a reason | PASS | "Only an empty folder can be deleted". |
| CRS-148 | Rename video | Rename > new title | Renamed; blank disabled | PASS | |
| CRS-149 | Video details | Click the card | Folder, upload time, duration, size, resolution, status, views, id | PASS | 160 × 120, 65.3 KB, "Ready". Thumbnail only, no player. |
| CRS-150 | Move video | Move > pick "QA Folder B 1128" > Move | Moved, folder counts change | PASS | The list offers folders only; a video cannot be moved back out of every folder. CRS-D12. |
| CRS-151 | Search and sort videos | Search "QA Tiny", "zzzzz"; sort by date, title, size, duration | Filter and order change | PASS | |
| CRS-152 | Delete video | Delete: Cancel, then "Delete Video" | Cancel keeps it; delete removes it from the host | PASS | Confirm warns that chapters playing it stop working. |
| CRS-153 | Delete empty folders | Trash on both QA folders | Deleted | PASS | `DELETE …/collections/{id}` 200 twice. The list refreshes a few seconds late. |
| CRS-154 | Pagination | More than 12 videos | Next/Previous | NOT RUN (library holds one video) | |
| CRS-155 | Cancel an upload in flight | Start a large upload, Cancel Upload | Upload abandoned and its placeholder removed | NOT RUN (only a 3 KB file was uploaded; it finishes at once) | |

### Class Notes (`/class-notes`)

| ID | Test case | Steps | Expected | Result | Notes |
|----|-----------|-------|----------|--------|-------|
| CRS-160 | Page loads | Open `/class-notes` | List or empty state, filters loaded | PASS | Empty to start with. `classnotes/list`, `list-batches`, `list-bundles` 200. One header action "Upload Note". |
| CRS-161 | Upload: wrong type | Choose a `.txt` | Refused | PASS | "Only PDF files are allowed for class notes." |
| CRS-162 | Upload: pick a PDF | Choose a small PDF | Page count, size meter, compression and watermark options, title from the file name, step 2 unlocks | PASS | "QA Class Note 1128.pdf" → title `Qa_Class_Note_1128`. |
| CRS-163 | Upload: required details | Leave chapter or course empty | Upload disabled | PASS | |
| CRS-164 | Upload: title rules | Type a title with spaces and symbols | Clear rule | FAIL | Spaces become "_" and other characters vanish as you type ("QA Class Note 1128 !@# ok" → `QA_Class_Note_1128__ok`), with no hint. A title of only spaces becomes "_" and is accepted; that note was saved as "_". CRS-D10. |
| CRS-165 | Upload: chapter picker lists the course's chapters | Open the chapter picker with a QA course selected; search "QA Kinematics" | Chapters of the selected course's syllabus | FAIL | Always the 107 chapters of the bundled `SYLLABUS_FIXED.json`. "No chapter matches "QA Kinematics"". The three chapters added to syllabus 1 in the wizard (ids 108 to 110) are missing too. CRS-D03. |
| CRS-166 | Upload: save | Chapter "Ch 1 — The Living World" (real click, typed search, Enter), courses "QA Course 1128 B" and "Demo People Course (Demo)", Upload | Note saved under the chapter picked | FAIL | Saved (`upload` 200, `save` 201) but the list and DB show chapter "QA Kinematics", subject "QA Physics". Same on the second upload. CRS-D03. |
| CRS-167 | Duplicate file | Choose the same PDF again | Refused before upload | PASS | "Duplicate PDF — This exact file is already uploaded as…"; Upload disabled. Two PDFs that differ only in a trailing comment count as the same after compression. |
| CRS-168 | Drawer keeps chapter, courses, batches | Upload, then look at step 2 | Kept for the next note | PASS | |
| CRS-169 | Close the drawer | Close button, Escape (real key) | Closes | PASS | |
| CRS-170 | List row | Read the row | File, chapter, courses, batches, size, checksum, date, actions | PASS | "Open PDF" link answers 200 `application/pdf` on the CDN. |
| CRS-171 | Copy CDN link | Click the link icon | URL on the clipboard, toast | PASS | |
| CRS-172 | Edit: chapter outside the course | Visibility > chapter "Biomolecules" with the demo course (5 chapters) > Save | Refused with a reason | PASS | "Chapter 9 is not in the syllabus of course Demo People Course (Demo)." Dialog stays open. |
| CRS-173 | Edit: chapter, courses, batches | Change the chapter, remove a course, add a batch, Save | Row updated | PASS | DB `chapterId=2`, title "Biological Classification"; batch chip shown. |
| CRS-174 | Edit the title | Look for a way to rename a note | Title editable | FAIL | The Visibility dialog has chapter, courses and batches only. The note saved as "_" could not be fixed. CRS-D10. |
| CRS-175 | Hide and show | Kebab > Hide from students; filter "Include hidden"; Show | Hidden notes leave the default list and come back | PASS | |
| CRS-176 | Empty state with only hidden notes | Hide the only note | Says nothing matches the filter | FAIL | "No class notes have been uploaded yet. Use Upload Note to add the first PDF." CRS-D18. |
| CRS-177 | Filters | Chapter, course, batch: one matching, one not | 1 row, then the filtered empty state | PASS | |
| CRS-178 | Search | Chapter name, subject, checksum; no match | Matches; empty state with "Clear" | PASS | |
| CRS-179 | Course pickers tell courses apart | Open the Courses dropdown | Each course identifiable | FAIL | Seven entries all read "IAT Coaching 2026" with no code or status. CRS-D10. |
| CRS-180 | Delete | Kebab > Delete: Cancel, then Delete | Cancel keeps it; delete removes it from the list | PASS | DB `deleted=1` for both QA notes. The PDF still answers 200 on the CDN, which the API doc describes as intended. |
| CRS-181 | Size limits | 15 MB after compression, 100 MB original | Refused over the limit | NOT RUN (no large upload was pushed to the shared test storage) | |

### eBooks (`/ebooks`)

| ID | Test case | Steps | Expected | Result | Notes |
|----|-----------|-------|----------|--------|-------|
| CRS-190 | Page loads | Open `/ebooks` | List or empty state | PASS | "No books yet". One header action "Add Book". |
| CRS-191 | Add: required fields | Submit with a blank title, bad link, no pages | Field errors | PASS | "Enter a title.", "Enter a full link starting with https://", "Enter the number of pages.", "Enter a number from 1 to 5000." (checked in the edit drawer, same form). |
| CRS-192 | Add: cover | Choose a PNG | Preview with Change / Remove cover | PASS | Uploaded on save (`upload-cover` 201). |
| CRS-193 | Add: PDF | Choose a PDF | File shown, page count filled in | PASS | Pages set to 1 from the file. |
| CRS-194 | Add: chapters | Add a chapter ending past the last page | Error | PASS | "The book has only 1 pages." (grammar, CRS-D18). |
| CRS-195 | Add: save | Title "QA eBook 1128", author, PDF, cover, one chapter > Add Book (two clicks 80 ms apart) | One book created | PASS | `upload-file` 201, `upload-cover` 201, `POST /admin/ebooks` 201 once. DB `e_books.id=1`. |
| CRS-196 | Edit | Kebab > Edit: change title, author, pages, add a chapter, Save | Saved | PASS | DB title "QA eBook 1128 Edited", `pageCount=3`. |
| CRS-197 | Edit: overlapping chapters | Chapters 1–1 and 1–2 | Refused or warned | FAIL | Saved as entered. CRS-D13. |
| CRS-198 | Access: give to a batch | Access > pick "Demo Live - Small Batch", end date 2027-12-31, Give Book | Batch listed, students get access | PASS | "8 students … can read". |
| CRS-199 | Access: end date in the past | Type 2020-01-01, Give Book | Blocked with a readable message | FAIL | Button stays enabled; server answer shown raw: "The expiry field must be at least 1795885479." CRS-D11. |
| CRS-200 | Access: students tab | Open Students; search; filter by batch and status | List with reading progress columns | PASS | 8 students, "Not opened". |
| CRS-201 | Access: revoke and restore one student | Revoke > confirm; Restore | Status flips, filters follow | PASS | |
| CRS-202 | Access: take back from the batch | Take Back > confirm | Batch shows "Taken back", counts 0 | PASS | "8 students lost access." |
| CRS-203 | Switch off and on | Kebab > Switch off (confirm); Switch on | Pill Off then On | PASS | Switch on needs no confirm. |
| CRS-204 | Search and status filter | Search by author; "Switched on" / "Switched off" | Filtered; "No matching books" when empty | PASS | |
| CRS-205 | Delete | Kebab > Delete: Cancel, then Delete | Removed | PASS | List empty again. |
| CRS-206 | Book file is protected | Read the list API and open the PDF address without signing in | Protected, or the console warns | FAIL | API says `fileProtected: false`; the PDF answers 200 to anyone, and still does after the book is deleted. The console never shows that flag. CRS-D05. |
| CRS-207 | Close the drawer | Escape (real key) with a title typed; Cancel | Closes, asking first if something was typed | FAIL | Escape does nothing; Cancel closes without asking. CRS-D09. |
| CRS-208 | PDF password | Add a password-protected PDF with its password | Stored, never shown again | NOT RUN (no protected PDF prepared) | |
| CRS-209 | Size limits | 100 MB PDF, 5 MB cover | Refused over the limit | NOT RUN (no large upload was pushed to the shared test storage) | |

### Question Bank (`/question-bank`)

| ID | Test case | Steps | Expected | Result | Notes |
|----|-----------|-------|----------|--------|-------|
| CRS-220 | Page loads | Open `/question-bank` | Stat tiles and the list | PASS | 102 questions at the start; `list?page=1&records=500` and `list-summary` 200. No header action. |
| CRS-221 | Stat tiles follow the data | Add questions, verify one, reset a challenge | Tiles change | PASS | 102 → 104 total, Verified 100 → 101 → 100, Challenged 1 → 0. |
| CRS-222 | Search | Id, chapter name, display key; no match | Matches; empty state | PASS | Client-side over the loaded list. |
| CRS-223 | Subject filter | Each subject | Counts add up to the total | PASS | 32 + 30 + 25 + 15 = 102. |
| CRS-224 | Status filter | Unverified, Verified, Without Solution, Challenged, PYQs | Each narrows | PASS | |
| CRS-225 | Sort | Each sortable column | Order changes | PASS | Level sorts by its name (Easy, Hard, Medium), not by difficulty (CRS-D18). |
| CRS-226 | Pagination | Next | Rows 11 to 20 | PASS | |
| CRS-227 | Copy id and key | Click the two copy icons | Clipboard, toast | PASS | |
| CRS-228 | Create a question | Look for an add action | A way to add a question of each type, with LaTeX and an image | NOT RUN (the console has no add, delete or image-replace action; the API has `add-single`) | Two rows were added through the API for the cases below. See the gap list. |
| CRS-229 | View | Kebab > View Details on QA question 2502 | Image and details | PASS | |
| CRS-230 | Edit: save | Level Medium, answer C, PYQ IAT, year, chapter, 2m, Save | Saved, row updated | PASS | DB `answerValue=C, level=2, pyqType=1, pyqYear=2022, averageTimeToSolveProblem=120`. |
| CRS-231 | Edit: validation | Save with nothing set; answer "ZZ"; year 1800 | Refused | FAIL | All saved without complaint. Letters are stripped from the year and average time as you type. CRS-D14. |
| CRS-232 | Edit: Cancel | Change fields, Cancel, reopen | Old values | PASS | |
| CRS-233 | Mark Verified / Unverify | Kebab > Mark Verified; Unverify | Icon, menu label and tile change | PASS | |
| CRS-234 | Remove Challenge | Filter "Challenged", kebab > Remove Challenge on QA question 2503 | Flag cleared | PASS | The row stays in the "Challenged" list until the filter is changed (CRS-D18). |
| CRS-235 | Delete a question | Look for a delete action | — | NOT RUN (no delete exists) | QA questions 2502 and 2503 stay. |
| CRS-236 | Solution image | Add or replace a solution | Upload | NOT RUN (only a free-text "Solution File Path" field exists) | |

### Practice Questions (`/practice-questions`)

| ID | Test case | Steps | Expected | Result | Notes |
|----|-----------|-------|----------|--------|-------|
| CRS-240 | Page loads | Open `/practice-questions` | Bundles, newest first | PASS | `list-question-bundles?page=1&size=6` 200. One header action "Upload Question Bundle". |
| CRS-241 | Upload dialog: validation | Wrong file type; blank or whitespace name | Message; Proceed disabled | PASS | "Please select a valid PDF file." |
| CRS-242 | Upload a question bundle | Name "QA Question Bundle 1128 B", a 2-page PDF, Proceed | Two questions created | FAIL | "0 of 2 question(s) were uploaded. Failed page(s): 1, 2 — SQLSTATE[23000]: Integrity constraint violation: 1048 Column 'answerValue' cannot be null … insert into `practice_question_bank` …". An empty bundle is left behind. CRS-D01. Run with a `requestAnimationFrame` shim because the tab was in the background (without it the dialog sat at "Uploading question 1 of 2... 0%"). |
| CRS-243 | Question types | Look for MCQ, numeric, multi-select and so on | A choice of type, LaTeX, image | NOT RUN (the screen makes one kind only: each PDF page becomes an image MCQ; there is no typed or LaTeX question) | |
| CRS-244 | Bundle search | Search by name; no match | Filtered; "No bundles match your search." | PASS | |
| CRS-245 | Select a bundle | Tick a bundle | Its questions load with a count | PASS | Two questions had been added to the QA bundle through the API (`answerValue: "A"`). |
| CRS-246 | Edit level, answer, average time | Click Medium / Hard, B / C, a preset | Saved at once | PASS | DB 1637: `answerValue=B, level=2`; 1638: `answerValue=C, level=3, averageTimeToSolveProblem=180`. Typing letters into Avg Time clears it and saves 0 with no message. |
| CRS-247 | Edit module and chapter | Module Mathematics, chapter "Chapter 7: Integrals" | Saved; chapter list follows the module | PASS | |
| CRS-248 | Verify | Click the Unverified pill | Verified; banner counts down | PASS | "All 2 questions verified". |
| CRS-249 | Filter and step through | "Unverified Only", "All Questions"; Next, Prev | Filtered; position shown | PASS | |
| CRS-250 | Create Quiz from Selected Bundles | Click it with one bundle ticked | Opens quiz creation with the bundle | PASS | `/quiz-creation?bundlesSelected=%5B13%5D`. The quiz wizard itself is another area. |
| CRS-251 | Delete a bundle | Delete: Cancel, then Delete | Cancel keeps it; delete removes bundle and questions | PASS | DB bundle `status=0`, questions `deleted=1`. The question image still answered 200 on the CDN two minutes later (edge cache or failed delete, not determined). |
| CRS-252 | Delete or replace one question | Look for it | — | NOT RUN (only whole-bundle delete exists) | |

## Workflows

### 1. Build a course

1. Syllabus first (workflow 2) so the course has its own tree. Done, syllabus 15.
2. A catalog item for the course code was created through the API (`QACRS1128`, catalog id 42), since the Catalog screen is another area.
3. Course Management > New Bundle > "QA Course 1128" / `QACRS1128` / QA syllabus. Created as bundle 70012, linked to the catalog item, 3 modules, 8 chapters, all off.
4. New Bundle again with the same code, "QA Course 1128 B". Created as 70013. **The catalog item moved to 70013 without any warning** and 70012 became a code-less Draft (CRS-D02).
5. New Bundle with an unknown code. Created as Draft 70014 with a clear info toast.
6. Modules and chapters cannot be added here: they come from the syllabus. Adding a chapter in the syllabus and publishing added it, switched off, to all three bundles.
7. QA Physics > chapter 1: switched on, then Edit. Added a PDF material, a PNG material, the quiz "Demo Weekly Quiz 1", the recap test "Hello" and the video "Demo Photosynthesis Basics". Dragged the video to the top, removed the PNG, saved. DB row matches.
8. Assigned the instructor "Vikram Nair (Video Demo)" (refused before the parts were saved, accepted after).
9. Reload: parts and order kept, but the material and quiz lost their names and the chapter total changed (CRS-D07).
10. QA Biology (second segment) > chapter 1: switched on, one PDF, saved.
11. Courses List: all three QA bundles listed; B is Active with "View Students" (none enrolled). "Move as Draft" turned it Draft (catalog status 0), "Enable the Course" turned it Active, and it was left as Draft at the end.
12. Course View from the row menu: segments, modules, chapters and parts match; inactive chapters are marked; videos cannot be previewed and materials cannot be opened (CRS-D06, CRS-D07).
13. Rename, delete or deactivate the bundle itself: not possible (CRS-065).

### 2. Syllabus

1. New Syllabus > "QA Syllabus 1128" / `QA_SYLLABUS_1128` / IAT / empty. Created.
2. Segments: added three, renamed, reordered, removed one with a module (confirm shown).
3. Modules: QA Physics and QA Chemistry in segment one, QA Biology in segment two.
4. Published once with no chapters at all (allowed, CRS-D15).
5. Chapters: added singly and by pasted list, reordered, renamed, removed. Reloaded mid-way: the draft came back. Downloaded the JSON. Published: 8 chapters.
6. After the course used it: chapters in use show "in use" and cannot be removed; an unused one was removed, one renamed, one added, the syllabus renamed, published. All three bundles followed.
7. Stale save and removal of in-use chapters are refused by the API with 409 (curl).

### 3. Bunny Admin

1. Created "QA Folder 1128", renamed it to "QA Folder 1128 Renamed".
2. Created a second folder with the same name: accepted (CRS-D12). Renamed it "QA Folder B 1128".
3. Opened the first folder, Upload Videos, chose a 3 KB MP4, "Upload 1 File". Uploaded, processed, 0:02.
4. Renamed the video to "QA Tiny Video Renamed", opened its details.
5. Moved it to "QA Folder B 1128".
6. Linked it in Video Content with Add New (source key typed by hand), then deleted that library row.
7. Deleted the video, then both folders. The library is back to the one video and one folder it had.

### 4. Class notes

1. Upload Note > small PDF. Title auto-filled.
2. Picked "Ch 1 — The Living World", courses "QA Course 1128 B" and "Demo People Course (Demo)". Uploaded. **Listed under "QA Kinematics / QA Physics"** (CRS-D03), with the title "_" because a spaces-only title had been typed first (CRS-D10).
3. Same file again: refused as a duplicate.
4. Visibility: a chapter outside the course's syllabus was refused; then chapter 2, one course, one batch saved.
5. Hid it, showed it, filtered by chapter, course, batch, searched.
6. Uploaded a second note with different content. Same wrong chapter label.
7. Deleted both. Rows are soft-deleted; the PDFs stay on the CDN (documented behaviour).

### 5. eBooks

1. Add Book > cover PNG, title, author, PDF (page count read from it), one chapter. Saved.
2. Edit > title, author, pages, a second (overlapping) chapter. Saved.
3. Access > gave it to "Demo Live - Small Batch" until 2027-12-31 (a past date was refused only by the server, with a raw message). 8 students.
4. Revoked and restored one student; took the book back from the batch.
5. Switched off, on; searched and filtered; deleted.

### 6. Question bank and practice questions

1. Question Bank has no create, delete or image upload, so "a question of each type with LaTeX and an image" could not be done there. Two questions (2502, and 2503 flagged as challenged) were added through `POST /admin/question-bank/add-single`. The first attempt without `questionMode` answered 500 (CRS-D14).
2. In the console: viewed 2502, edited level, answer, PYQ, year, chapter and average time, verified and unverified it, removed the challenge from 2503, used every filter.
3. Practice Questions > Upload Question Bundle with a 2-page PDF: **no question was created** (CRS-D01). A direct API call with maths symbols in the OCR text answered 500 as well (CRS-D04).
4. Two questions were added to the QA bundle through the API with an answer set. In the console: set level, answer, average time, module, chapter, verified both, filtered, stepped through, opened quiz creation with the bundle.
5. Deleted both QA bundles.

## Defects

### Status on 2 December 2026

| Defect | Outcome |
|---|---|
| CRS-D01 | Fixed. A PDF upload creates one practice question per page (run against the local API with a real two-page PDF). Failures read as plain sentences, leave no image behind, and an all-fail bundle is removed. Not walked through the upload dialog in a browser. |
| CRS-D02 | Fixed. A new bundle on a course code that already has one is refused, naming the course. The Catalog save also refuses to link a course that another catalog item already sells; an item already on the course keeps it. |
| CRS-D03 | Fixed. Staff pick prep journey, then syllabus, then chapter from the live syllabus; the note stores that chapter. A course where the chapter differs is refused. |
| CRS-D04 | Fixed. The OCR text column is utf8mb4 (migration `2026_12_09_100001`). |
| CRS-D05 | Fixed in code. A book PDF is only ever stored in the private zone; with no private zone the upload is refused. Needs `BUNNY_EBOOKS_*` set in production. Unprotected books are flagged in the console. |
| CRS-D06 | Fixed. One shared player on Video Content, Course Management, Course View and Bunny Admin. Seen playing in Bunny Admin with the test video; the other placements were not opened. |
| CRS-D07 | Fixed. Quiz names and durations are read from the quiz; a material keeps its file name (new uploads only). |
| CRS-D08 | Accepted as is. |
| CRS-D09 | Fixed. Escape closes these dialogs; New Bundle, the parts editor and the eBooks drawer ask before discarding typed input. |
| CRS-D10 | Fixed. Blank titles refused, disallowed characters explained, title editable, courses shown with code and Draft marker. |
| CRS-D11 | Fixed. |
| CRS-D12 | Fixed. Duplicate folder names refused, skipped files named, Move offers "No folder". |
| CRS-D13 | Fixed. Overlapping ranges refused; page count comes from the PDF and is read-only. |
| CRS-D14 | Fixed, console and server. |
| CRS-D15 | Fixed. A syllabus with an empty module cannot be published. |
| CRS-D16 | Fixed. Real subject and chapter names, thumbnails from the API, and Add New checks the video exists on the host. |
| CRS-D17 | Partly fixed. Files are deleted from storage (class notes, eBooks, practice bundles) and chapter materials upload on save. The CDN keeps serving a cached copy until `BUNNY_FILES_PURGE_KEY` is set. |
| CRS-D18 | Fixed, except the "Challenged" list slip, which could not be reproduced. |

### CRS-D01 — Blocker — Practice Questions: uploading a question bundle creates no questions
- Screen: `/practice-questions`.
- Steps: Upload Question Bundle > name "QA Question Bundle 1128 B" > any PDF > Proceed.
- Expected: one question per page.
- Actual: every page fails; the dialog and toast read "0 of 2 question(s) were uploaded. Failed page(s): 1, 2 — SQLSTATE[23000]: Integrity constraint violation: 1048 Column 'answerValue' cannot be null (Connection: mysql … SQL: insert into `practice_question_bank` …". An empty bundle remains (ids 12 and 13 here). The raw SQL error is shown to the user.
- Evidence: `SHOW COLUMNS` on the local table: `answerValue varchar(20) NOT NULL`, no default. Sending `answerValue: ""` fails the same way (empty strings arrive as null); `answerValue: "A"` succeeds.
- Suspected: `src/pages/PracticeQuestionsPage.jsx` `processPdf` (around line 213) sends no `answerValue`; `crispr-api app/Modules/Quiz/Services/PracticeQuestionService.php:148` inserts `$input['answerValue'] ?? null`. The test fixture migration `2026_10_02_100002_create_legacy_test_fixtures.php:341` declares the column nullable, so the feature tests would not catch it.
- Inferred, not verified: that the production table is NOT NULL like the local one; and that each failed page leaves its image in storage (the service uploads the image before the insert).

### CRS-D02 — Major — Course Management: a new bundle on an existing course code silently takes over the catalog item
- Screen: `/course-management` > New Bundle.
- Steps: create "QA Course 1128" with code `QACRS1128`; create "QA Course 1128 B" with the same code.
- Expected: refusal, or a confirmation naming the course that already sells under that code.
- Actual: plain success toast both times. DB: `catalog.id=42 fk_id_course_bundle` 70012 → 70013. The first bundle turns into a code-less Draft whose status cannot be changed, and no screen can point the catalog item back, rename a bundle or delete one. Typing a live code such as CR0005 would detach the live course from its content the same way.
- Suspected: `crispr-api app/Modules/Course/Services/CourseBundleService.php:48` (unconditional update), `src/pages/CourseManagementPage.jsx:992-1008`.

### CRS-D03 — Major — Class Notes: the chapter picker is a hard-coded syllabus, so notes land on the wrong chapter
- Screen: `/class-notes`, upload drawer, Visibility dialog and the chapter filter.
- Steps: Upload Note > PDF > chapter "Ch 1 — The Living World (Biology · Plus One)" > courses "QA Course 1128 B" (built on another syllabus) and "Demo People Course (Demo)" > Upload.
- Expected: the picker offers the chapters of the selected courses; the note is stored under the chapter shown.
- Actual: the picker always lists the 107 chapters of `SYLLABUS_FIXED.json`. The note was stored as `chapterId=1, chapterTitle="QA Kinematics", subject="QA Physics"` and listed that way. Chapters 108 to 110, added to "IAT 2026 - Complete Syllabus" in the Syllabus wizard, cannot be chosen at all.
- Evidence: `GET /admin/classnotes/list` row above; bundled file has 107 chapters (max id 107), `GET /admin/syllabus/1` has 110.
- Suspected: `src/lib/classNotesApi.js:87` (`flattenSyllabusChapters(data = syllabusFixed)`), used by `src/pages/ClassNotesPage.jsx`.

### CRS-D04 — Major — Practice question API fails when the OCR text has characters outside Latin-1
- Screen: `/practice-questions` upload (reached through the API in this run).
- Steps: `POST /admin/quiz/add-single-quiz-question` with `ocrText` "… ∫₀¹ x² dx …".
- Actual: 500, "SQLSTATE[HY000]: General error: 3988 Conversion from collation utf8mb4_unicode_ci into latin1_swedish_ci impossible for parameter". The same call with plain ASCII text returns 200.
- Inferred: the upload dialog sends Tesseract's text for every page, so pages whose OCR text contains such symbols would fail once CRS-D01 is fixed. Not seen through the UI because CRS-D01 fails first.
- Suspected: the `questionOCR` column of `practice_question_bank` (latin1), written in `PracticeQuestionService.php:150`.

### CRS-D05 — Major — eBooks: the book PDF is publicly downloadable and the console does not say so
- Screen: `/ebooks`.
- Steps: add a book with an uploaded PDF; read `GET /admin/ebooks`; open `contentURL` without signing in.
- Actual: `fileProtected: false`; `https://test-crispr-learn.b-cdn.net/ebooks/ebooks_….pdf` answers 200, and still does after the book is deleted. Nothing in `src/` reads `fileProtected`, so staff get no warning. `docs/EBOOKS_API.md` says to re-upload any book that shows false.
- Caveat: the local `.env` has no `BUNNY_EBOOKS_*`, which is what makes uploads fall back to the general zone. Whether production has them set was not checked. The missing warning is the console defect.

### CRS-D06 — Major — No video can be previewed anywhere in the console
- Screens: Course Management (video picker preview and chapter video modal), Video Content (View and Edit), Course View.
- Actual: "Video preview is not available here yet" / "Preview is not available here yet" / a camera emoji. Bunny Admin's details dialog shows a thumbnail only.
- Files: `src/pages/CourseManagementPage.jsx:2072` and `:2218`, `src/pages/VideoContentPage.jsx:157` and `:952`, `src/pages/CourseViewPage.jsx:455`.
- Note: today's empty test library would stop old videos playing anyway; this is about there being no player at all.

### CRS-D07 — Minor — Course parts lose their names and totals after a reload
- Screens: `/course-management`, `/course-view`.
- Steps: add a PDF material and a quiz to a chapter, save, reload.
- Actual: material "QA Material 1128.pdf" becomes "Material (PDF)" (Course View: "Material dd7b9d40-…" with no link to the file); quiz becomes "Quiz DEMO-BATCH-QUIZ-1"; the chapter total shows "1h 25m" straight after saving and "25m" after reload. The save body carries only order, type and reference.

### CRS-D08 — Minor — Courses List search does not search categories
- Placeholder "Search courses by name, ID, or category..."; `searchKey=IAT` returns 7 of the 8 IAT bundles and `searchKey=Biology` returns 0. `CourseBundleService::list` matches title and catalog code.

### CRS-D09 — Minor — Dialogs close inconsistently and drop unsaved input without asking
- Escape (real key) does nothing on the Enrolled Students modal and the eBooks Add/Edit drawer, but closes the Class Notes upload drawer.
- A backdrop click closes New Bundle and the Video Content edit dialog and discards what was typed.
- "Cancel" in the chapter parts editor discards unsaved parts with no confirmation; eBooks Cancel likewise.

### CRS-D10 — Minor — Class Notes: title handling and look-alike courses
- A title of spaces is accepted and saved as "_"; characters are rewritten while typing with no hint (`sanitizeTitle` in `src/lib/classNotesApi.js:60`).
- A note's title cannot be changed after upload.
- The course pickers and filter list seven identical "IAT Coaching 2026" entries (no code, no Draft marker).

### CRS-D11 — Minor — eBooks: past end date reaches the server and its raw message is shown
- Access > typed date 2020-01-01 > Give Book: toast "Not given — The expiry field must be at least 1795885479."

### CRS-D12 — Minor — Bunny Admin: duplicate folder names, silent rejects, no way out of folders
- Two folders can carry the same name. A non-video file chosen for upload is dropped with no message. Move offers folders only, so a video cannot be returned to "no folder".

### CRS-D13 — Minor — eBooks: overlapping chapter page ranges are accepted
- Chapters 1–1 and 1–2 saved as entered (`chapterConfig` in DB). The page count can also be edited to a number the PDF does not have.

### CRS-D14 — Minor — Question Bank: no validation on edit; `add-single` answers 500 on a missing field
- Console: saving with no level or chapter, answer "ZZ" on an MCQ and PYQ year 1800 are all accepted.
- API (not used by the console): `POST /admin/question-bank/add-single` without `questionMode` → 500 "Malformed UTF-8 characters" (the underlying error is "Column 'questionMode' cannot be null", logged in `storage/logs/laravel.log`).

### CRS-D15 — Minor — Syllabus: modules with no chapters can be published
- Review and Publish went through with three empty modules; bundles built on it show modules with nothing to switch on.

### CRS-D16 — Minor — Video Content: placeholder names and missing thumbnails
- Subjects and chapters come from `crispr-api app/Modules/VideoLibrary/Services/VideoLibraryService.php:241-242`: a fixed list for ids 1 to 8 (including "Computer Science, English, History, Geography") and "Module N" / "Chapter N" for the rest, so the 1,500 real videos read "Subject: Module 12, Chapter: Chapter 2".
- No row shows a thumbnail. Inferred cause: `VITE_BUNNY_CDN_HOSTNAME` is not set for the dev build (`src/lib/videoLibraryApi.js:24-28`).
- Add New takes a hand-typed source directory and key and does not check them against the video host.

### CRS-D17 — Minor — Files are left in storage
- A chapter material that is uploaded and then removed or cancelled before saving stays in storage (upload happens on pick).
- A practice question image was still served by the CDN after its bundle was deleted (cause not determined).
- Deleted class notes and eBooks keep their files (class notes: documented as intended).

### CRS-D18 — Cosmetic — Wording and small display slips
- Browser tab title "VegaPilot React Migration" on every screen; Courses List description mentions "the legacy workflow".
- "1 modules", "1 parts", "The book has only 1 pages."; Syllabus says "No classes yet." for segments.
- Parts editor hint refers to an "Add More Parts" section that does not exist.
- Class Notes says "No class notes have been uploaded yet" when the only notes are hidden.
- Question Bank: Level sorts alphabetically; a question stays in the "Challenged" list after its challenge is removed; a PNG question image is returned labelled `data:image/jpeg`.
- Course View shows decorative progress rings.

## Demo / mock / placeholder findings

| Finding | Where |
|---------|-------|
| Syllabus page falls back to a bundled syllabus file when the API cannot be reached, and then offers a JSON download only | `src/lib/syllabusApi.js:14-30`, `src/pages/SyllabusPage.jsx:295`, `SYLLABUS_FIXED.json` |
| Class Notes takes its chapters from the same bundled file at all times (CRS-D03) | `src/lib/classNotesApi.js:87` |
| Question Bank and Practice Questions use a third hard-coded chapter table | `src/lib/questionBankApi.js:95-128` (mirrors `crispr-api App\Support\Syllabus\Chapters`) |
| Video subject and chapter names are generated placeholders (CRS-D16) | `crispr-api app/Modules/VideoLibrary/Services/VideoLibraryService.php:241-242` |
| "Preview is not available here yet" in five places (CRS-D06) | files listed under CRS-D06 |
| Course View progress rings are fixed by part type | `src/pages/CourseViewPage.jsx:415` |
| Question Bank "Solution File Path" is a free-text path; no solution or question image upload, no add, no delete, although the API has `add-single`, `update-question-image`, `update-solution-image` | `src/pages/QuestionBankPage.jsx`, `crispr-api app/Modules/QuestionBank/Routes` |
| Practice Questions builds image-only MCQs from PDF pages; no typed, numeric or LaTeX question and no single-question delete | `src/pages/PracticeQuestionsPage.jsx` |
| Course bundles cannot be renamed, deleted or re-linked; syllabuses cannot be deleted | `src/pages/CourseManagementPage.jsx`, Course routes |
| Migration wording in user-facing copy | `src/pages/CoursesListPage.jsx:309`, document title |
| Local data: five code-less "IAT Coaching 2026" Draft bundles (ids 70001 to 70005) and four unused "IAT Syllabus" copies. Data, not code; likely left by the behaviour in CRS-D02 | database |

No invented data was found: every list on these screens came from an API call seen in the network log.

## Data created

Left in the local database:
- Syllabus id 15, code `QA_SYLLABUS_1128`, name "QA Syllabus 1128 Edited" (2 segments, 3 modules, 8 chapters). No delete exists.
- Course bundles 70012 "QA Course 1128" (Draft, no code), 70013 "QA Course 1128 B" (`QACRS1128`, left as Draft), 70014 "QA Course 1128 NoCatalog" (Draft). `chapter_config` rows 230 and 231 on bundle 70013, with instructor 1062 on the first. No delete exists.
- Catalog item id 42, code `QACRS1128`, "QA Course Catalog Item 1128", created through the API, status 0.
- Question Bank rows 2502 and 2503 (created through the API, both unverified, challenge cleared). No delete exists.
- Chapter material files in the test storage: three uploads (two PDFs, one PNG).

Created and removed again (soft-deleted rows remain):
- Class notes ids 1 and 2; eBook id 1 with 8 access rows for the demo batch "Demo Live - Small Batch" (taken back); practice bundles 12 and 13 with questions 1637 and 1638; video library row 31565.
- Bunny test library: two folders and one video, all deleted. "Test Video" and its video were not touched.
- Their files (two class note PDFs, one eBook PDF and cover, two practice question images) may still be in the test storage zone.

Changed on demo data:
- "Demo Free To Delete 1" (video library 31549) deleted, as the demo seeder intends.
- "Demo Short Clip" (31557) renamed and restored. DEMOPPL1 moved to Draft and back to Active.
