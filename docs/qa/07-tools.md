# QA: Tools (Attendance, Assets, Library, Signage, Forms, Surveys)

Screens covered: `/offline-attendance`, `/attendance-mapping`, `/attendance-capture-location`, `/assets`, `/library`,
`/digital-signage` (Overview, Loops, Screens, Branding Kit, Alerts, Media, Old schedules), `/forms`, `/feedback-summary`,
`/survey-dashboard`, `/login-attempts`, `/mobile-app-settings`, `/branding-stage`.
Tested on 28 Nov 2026 against the local backend (`127.0.0.1:3004`, DB `crispr_learning`) as super admin, dev build (React StrictMode on).
Results: **251 cases: 209 Pass, 23 Fail, 2 Blocked (outbound), 17 Not run. 27 defects: 0 Blocker, 2 Major, 20 Minor, 5 Cosmetic**.
Headline: every screen loads without a crash and all six workflows complete, except that **adding an Attendance Capture Location for a batch fails (422)** and its auto-notify options are not acted on by anything in the backend. Bunny test-zone uploads (asset photo, invoice PDF, signage media, kit logo) now work.

Method notes that affect how to read the results:
- The browser pane was driven mostly by script (`element.click()`, native value setter + `input` event) with real mouse/key events where a control needed them. Downloads were captured by intercepting the blob (`URL.createObjectURL`) and `window.open`, so "file produced" means the blob / print document was generated with the stated content; the OS save / print dialog itself was not seen.
- Console 409/422 lines seen during the run all come from negative tests in this document.

## Re-test, 2 December 2026

Every case that failed or was blocked on 28 Nov was re-run in the browser against the current code (dev build, `127.0.0.1:5173`, local API, super admin). All 23 former failures now pass, and the 2 outbound cases were taken to the confirm / preview step again. Both now show the right content, but nothing was sent. **Re-run 25: now PASS 23, still FAIL 0, BLOCKED 2 (outbound), not re-run 0.** The re-test found 4 new defects (DEF-28 to DEF-31): 1 Major (the survey batch picker selects every batch when it opens), 1 Minor and 2 Cosmetic. Owner decision: auto-notify was removed from Attendance Capture Locations (DEF-02), so the notify part of the original TLS-136 expectation and TLS-142 (NOT RUN on 28 Nov) are now **N/A (owner decision)**: the Add dialog no longer has a notify select.

| Case | 28 Nov | 2 Dec | Notes |
|---|---|---|---|
| TLS-004 | FAIL | PASS | Real hover set `aria-expanded=true`, then a real click left it `true` with Add Asset / Export items visible |
| TLS-011 | FAIL | PASS | Two `click()` calls on Add Asset in one tick: one asset, A023 `QA Double Submit Retest` (DB `assets.id=23`, only row with that name) |
| TLS-016 | FAIL | PASS | A023 (₹1,180) → Enter manually → 99999 → Save: "The current value cannot be more than the total invoice amount (₹1,180.00)." + "Check the form"; not saved |
| TLS-017 | FAIL | PASS | Real Escape key closed the A023 details drawer |
| TLS-034 | FAIL | PASS | Uploaded a 1-page PDF to A023, then Remove → Remove Invoice. "Earlier versions (1)" lists `qa-retest-invoice.pdf` with "File removed" and no link; the old URL returns 404 |
| TLS-094 | FAIL | PASS | From 1 Jun: To gets `max=2026-08-31`; typing To 28 Nov is pulled back to 31 Aug with "A range can be at most 92 days, so To was moved to 31 Aug 2026." Apply loads 1 Jun–31 Aug, no 422 |
| TLS-106 | BLOCKED (outbound) | BLOCKED (outbound) | Ticked Offline Demo Anu 1 Dec → "Notify Parents (1)" → dialog names the student, date, batch and parent (masked mobile), button "Notify 1 parent". DEF-08 wording gone. Adding A.K.Sivananth (no parent) shows "1 of 2 will be skipped — 1 has no parent linked". Cancelled |
| TLS-107 | BLOCKED (outbound) | BLOCKED (outbound) | Batch list now holds only offline (type 1) batches. 24 Nov, Demo Offline - Calicut Morning → Preview: 1 absentee (Meera) and "1 absent student left out: the parent was already notified for this date." (Farhan, log id 54). 27 and 28 Nov are now institution holidays (rows 49, 50, added by another session), so the original date shows 0 absentees. Cancelled |
| TLS-116 | FAIL | PASS | Calendar View → Anu + Joel, Nov 2026 → Show Calendar → 24 Nov details → Done: no `console.error`, no "Cannot update a component" warning |
| TLS-124 | FAIL | PASS | Biometric ID `abc`: "Use digits only, for example 10001.", Add Mapping disabled (`inputmode=numeric`). The API also refuses it (422 "The Biometric ID must contain digits only…") |
| TLS-125 | FAIL | PASS | Expiry date has `min=2026-12-02`; 1 Jan 2026 gives "The expiry date cannot be in the past." and the button stays disabled. The API refuses `accessExpiryAt` in the past (422) |
| TLS-137 | FAIL | PASS | Batch Library Demo - NEET 2027 A + Library Demo - Calicut Centre → "Mapping Saved" (DB `attendance_capture_locations.id=23`, `subjectId "73"`, `notifySchedule none`) |
| TLS-139 | FAIL | PASS | Row 23 → Edit: the subject is kept and Update Mapping is enabled. Added Library Demo - Kochi Centre → "Mapping Updated" and the row lists both. Row then removed (Remove → confirm) |
| TLS-154 | FAIL | PASS | Uploaded `qa-retest-signage.png`: card reads "4s ago" |
| TLS-155 | FAIL | PASS | Dialog no longer guesses a name ("The stored name is shown once the upload is done"). Toast "Saved as 448ba421-…_01122026_qa-retest-signage-2.png" matches the stored file. Both files deleted. Date part is UTC, see DEF-28 |
| TLS-191 | FAIL | PASS | Screens tab open, DEMOCAL1 paired via `POST /player/pair`, Overview → Screens: "TV paired" with no reload. Unpaired again from the row menu |
| TLS-224 | FAIL | PASS | Aditi Menon (Forms Demo)'s Exam Results Consent → Other forms → Admission Form View: title "Submission — Admission Form" |
| TLS-236 | FAIL | PASS | Tiles show "Last received …" on all 6 titles (e.g. Molecular Biology by Amith May 21, 2026; Live Class by RK May 21, 2026) |
| TLS-245 | FAIL | PASS | Request `summary?sortBy=lastUpdate&sortOrder=DESC`; tiles run Nov 16, 15, 14, May 21 … |
| TLS-255 | FAIL | PASS | Survey 101: "Batch ID 8 — This batch no longer exists" (batch 8 is not in `candidate_batches`); survey 100: "IAT 2027 - Batch A1 — Inactive batch" + Batch ID 8 |
| TLS-266 | FAIL | PASS | New `QA Retest Survey` (105): Pause asks first; Recall shows "Recall survey … cannot be undone", Cancel keeps it Paused, Recall → Recalled and the menu drops Resume/Pause/Recall |
| TLS-267 | FAIL | PASS | Badges seen: Live, Paused, Recalled; filter options come from the same `SURVEY_STATUS_LABEL` (Live / Paused / Recalled) |
| TLS-268 | FAIL | PASS | Survey 101 "Closes 21 Sept 2032, 09:54 am". But see DEF-29 for survey 100 |
| TLS-295 | FAIL | PASS | IAT 2031 added, then added again: "Journey Already Exists — IAT 2031 is already in the list…". The server service also refuses it |
| TLS-298 | FAIL | PASS | Delete → "Delete preparation journey — Delete IAT 2031?" → Delete → removed |

**Still open:** none of DEF-01, DEF-03 to DEF-23, DEF-25 to DEF-27 reproduce. DEF-02 is closed by owner decision. DEF-24 (survey CSV time zone) belongs to TLS-260, which passed and was not re-run.

**New defects**

- **DEF-28 · Cosmetic · Signage stored file names carry the UTC date, not today's date in India.** Steps: Media → Upload a file between 00:00 and 05:30 IST (done at about 1:30 am IST on 2 Dec). Expected: `…_02122026_…` (the dialog says "today's date"). Actual: `448ba421-…_01122026_qa-retest-signage-2.png`. Cause: `crispr-api/app/Modules/Signage/Support/BunnySignageStorageService.php:100` uses `now()->format('dmY')` with `config/app.php` timezone `UTC`.
- **DEF-29 · Minor · A survey whose deadline has passed still shows "Live" and an undated close time.** Survey 100 has `closesAt=1779353478` (21 May 2026, 2:21 pm IST, already past) and `status=1`. The list shows "Closes 21 May, 02:21 pm" with no year, because it is the current year, next to a green "Live" badge. Expected: shown as closed, for example "Closed 21 May 2026". Seen on `/survey-dashboard`.
- **DEF-30 · Major · Create Survey: opening the batch picker selects every batch.** Steps: Create Survey → Target Audience "Multi Selected Batches" → click the "Select Batches" box with the mouse. Expected: the list opens with nothing ticked. Actual: "32 batches selected", every box ticked. Reproduced twice: Clear All, close, click again, and all 32 are ticked again. An admin who then ticks one batch and saves targets every batch. Cause: `src/pages/SurveyDashboardPage.jsx:949` wraps `BatchMultiSelect` in a `<label>`. A click on the trigger opens the list, and the label then forwards the click to its first labelable child, the "Select All" button (line 104). Workaround used here: Clear All, then tick the batch.
- **DEF-31 · Cosmetic · Capture Locations tab title differs from the page heading.** The browser title is "Crispr Pilot - Default Attendance Location", but the heading and menu say "Attendance Capture Locations".

**Data created (2 Dec re-test)**
- Asset **A023** `QA Double Submit Retest` (DB id 23, active, ₹1,180, no image). Its invoice `qa-retest-invoice.pdf` was uploaded to the Bunny test zone and then removed (history keeps the entries). Assets cannot be deleted from the UI.
- Survey **105** `QA Retest Survey` (batch Library Demo - NEET 2027 A, recalled, 0 responses).
- Created and removed again: capture location row 23, signage files `qa-retest-signage.png` and `qa-retest-signage-2.png`, preparation journey IAT 2031.
- DEMOCAL1 was paired through the player API and unpaired again (pairing code unchanged).
- Nothing was sent: both Notify Parents dialogs were cancelled.


### Changes after the re-test (2 December 2026)

| Item | Outcome |
|---|---|
| DEF-30 | Opening the Select Batches or Select Courses picker in Create Survey no longer ticks everything. Confirmed in the code; the click was not repeated in the browser. |
| DEF-29 | A survey past its close date shows "Closed" with the full date (status derived from the close date; filter has Closed). Students already do not see closed surveys. |
| DEF-28 | Signage file names carry the India date. |
| DEF-31 | The tab title reads "Attendance Capture Locations". |

## Second re-test, 2 December 2026

Re-run at about 02:35 to 02:45 IST on 2 Dec in the browser (own tab, `127.0.0.1:5173`, local API, super admin). The first re-test had no case still failing, so this pass covered the four new defects and the four "Changes after the re-test" rows (the same four items). All four now pass. The two outbound cases (TLS-106, TLS-107) stay BLOCKED by rule and were not re-opened. **Checked 4, PASS 4, still FAIL 0, BLOCKED 0, N/A (owner decision) 0.**

| Item | Before | Now | Notes |
|---|---|---|---|
| DEF-30 (Create Survey picker ticks all) | FAIL (Major) | PASS | Create Survey > Target Audience "Multi Selected Batches" > real mouse click on "Select Batches": list open, 0 of 34 batch boxes ticked, trigger still "Select Batches". Closed and reopened with the mouse: still 0. Ticked one batch (Adm Demo NEET 2027 - One Seat): trigger shows that name with badge 1; close and reopen keeps exactly that one. Switched to "Multi Selected Courses" > click "Select Courses": 0 of 12 ticked, also after close and reopen. Dialog cancelled; no survey saved |
| DEF-29 (past survey shows Live) | FAIL (Minor) | PASS | Survey 100 row: "Closed 21 May 2026" with a "Closed" badge. Status filter offers All Statuses / Live / Paused / Recalled / Closed; Closed lists only survey 100, Live lists 102 and 101. Survey 103 (recalled) still reads "Closes 31 Dec, 06:00 pm" (future, current year, so no year shown, as intended) |
| DEF-28 (signage name uses UTC date) | FAIL (Cosmetic) | PASS | Uploaded `qa-retest2-signage.png` at 02:40 IST (UTC still 1 Dec, 21:10). `POST /admin/signage/bunny/upload` 201, zone `test-crispr`, ObjectName `9b0352c7-…_02122026_qa-retest2-signage.png`: the India date. Card shows the original name with the stored URL on Open. Deleted via the card's trash > "Delete this asset?" > DELETE: toast "Media deleted", folder empty again |
| DEF-31 (Capture Locations tab title) | FAIL (Cosmetic) | PASS | `/attendance-capture-location`: title "Crispr Pilot - Attendance Capture Locations", heading "Attendance Capture Locations" |

Still open: nothing from this pass. No new defects.

Data created (second re-test):
- Signage file `9b0352c7-…_02122026_qa-retest2-signage.png` (282 B PNG) uploaded to the Bunny test zone and deleted again.
- No survey created or saved; nothing sent.

## Test cases

### Assets (`/assets`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| TLS-001 | Page loads | Open `/assets` | Header, 4 stat tiles, table from `GET /admin/asset/list` (200), no console error | PASS | 19 assets at start; every request is doubled (StrictMode, dev only) |
| TLS-002 | Stat tiles match the list | Compare tiles with rows / API `summary` | Total, Active/Inactive, Total Invoice, Current Value agree | PASS | 19 → 21 after two adds; ₹7,79,034 + 2 × ₹11,800 = ₹8,02,634 shown |
| TLS-003 | Header actions menu content | Open the round menu | Add Asset, Export to Excel (.xlsx), Export to CSV | PASS | |
| TLS-004 | Header menu opens on hover and stays usable on click | Hover the round button, then click it | Menu stays open | FAIL | Hover opens it (`aria-expanded=true`), the click then toggles it shut. See DEF-13 |
| TLS-005 | Add Asset: required fields | Add Asset → submit empty | 7 field errors + "Check the form" toast, nothing saved | PASS | name, type, location, value excl. GST, GST, vendor, payment mode |
| TLS-006 | Add Asset: GSTIN format | Vendor GSTIN `badgstin` → submit | "Enter a 15-character GSTIN…" | PASS | |
| TLS-007 | Add Asset: put-to-use before invoice date | Invoice 28 Nov 2025, put to use 1 Nov 2025 | "Date put to use cannot be before the invoice date." | PASS | |
| TLS-008 | Add Asset: live totals | Excl. GST 10000, GST 1800, depreciation 20 %, put to use 28 Nov 2025 | Total ₹11,800.00; current value = total − total × 20 % × years | PASS | Showed ₹9,436 (1.0019 years elapsed); matches the formula |
| TLS-009 | Add Asset: invoice must be a PDF | Choose `qa.txt` as invoice | "The invoice must be a PDF." | PASS | |
| TLS-010 | Add Asset with photo + invoice PDF (happy path) | Fill all, choose 64 px PNG + 1-page PDF, Add Asset | Asset saved with next ID, image and invoice uploaded, toast, row on top of list | PASS | A020 created; `upload-image` 200, `upload-invoice` 200; both Bunny test-zone URLs return 200; DB row `assets.id=20` has `imageURL`, `invoiceURL`, `valueOriginal=1180000` |
| TLS-011 | Add Asset: double-submit protection | Fire two submits in the same tick | One asset | FAIL | Two assets (A020, A021) were created. Scripted double click only; button does show "Saving…" disabled afterwards. See DEF-14 |
| TLS-012 | View Details drawer | Row kebab → View Details on A020 | All fields, image, invoice View/Download links, history entries | PASS | History: Asset added, Image added, Invoice uploaded |
| TLS-013 | Edit Asset: prefilled values | Details → Edit | Form shows saved values, title "Edit Asset A020" | PASS | |
| TLS-014 | Edit Asset: depreciation validation | Enter `abc`, then `150` | "Enter a whole number from 0 to 100." | PASS | |
| TLS-015 | Edit Asset: save rename + manual current value | Rename, switch "Enter manually", type value, save | "Asset updated", row shows new name and value with `M` marker | PASS | Saved; list shows `₹99,999M` |
| TLS-016 | Edit Asset: manual current value sanity | Manual current value 99999 on an ₹11,800 asset | Rejected or warned | FAIL | Accepted and counted in the "Current Value" tile. See DEF-10 |
| TLS-017 | Drawer closes on Escape | Open details drawer, press Escape | Drawer closes | FAIL | Stays open (real key press). Backdrop click and × close it. See DEF-12 |
| TLS-018 | Mark Inactive: cancel | Kebab → Mark Inactive → Cancel | No change | PASS | |
| TLS-019 | Mark Inactive: confirm | Kebab → Mark Inactive → confirm | Status INACTIVE, tile 16/5, history "Marked inactive" | PASS | A021; DB `status=0` |
| TLS-020 | Search | Type `QA Test`, `A005`, `Epson`, nonsense | Matching rows; stats follow; empty state "No Assets Found … Clear all filters" | PASS | |
| TLS-021 | Status filter | Inactive / Active / All | Row counts 5 / 16 / 21 | PASS | |
| TLS-022 | Type filter | Furnitures | A010, A008, A009 | PASS | |
| TLS-023 | Purchase date range | From 1 Oct 2026, To 31 Oct 2026 | A019, A010 | PASS | |
| TLS-024 | Location & Value drawer | Basis "Total invoice amount", min 40000, max 50000, Apply | 7 assets between ₹40k and ₹50k, badge "(1)" on the button | PASS | Request `valueMin=4000000&valueMax=5000000&valueBasis=invoice` |
| TLS-025 | Clear filters | Clear | All 21 rows | PASS | |
| TLS-026 | Sorting | Click Asset ID, Asset Name, Total Invoice, Current Value headers twice | Ascending / descending server-side order | PASS | Purchase Date / Put to Use headers not clicked |
| TLS-027 | Pagination and page size | Next; Show 50 | Page 2 shows row 21; 50 shows all | PASS | |
| TLS-028 | Select several + Generate QR PDF | Tick A020, A021, A004 → Generate QR PDF | PDF `Assets_QR_<date>.pdf`, toast with sticker count | PASS | 3,056-byte `%PDF-1.7`; toast "3 stickers on 1 A4 page (1″ × 1″)". Page not rendered visually |
| TLS-029 | Single QR sticker | Kebab → Download QR Sticker | `Assets_QR_A021.pdf` | PASS | |
| TLS-030 | View QR Code | Kebab → View QR Code → Download PNG | Dialog with QR, `A020_QR.png` | PASS | QR payload is the Asset ID (per `assetQr.js`); not scanned |
| TLS-031 | Export CSV | Menu → Export to CSV | `Assets_<date>.csv`, one line per asset, filters line | PASS | 21 data rows; QA row carries excl. GST, GST, total, depreciation, current, "Manual" |
| TLS-032 | Export Excel | Menu → Export to Excel | `.xlsx` blob | PASS | 28 KB zip (`PK`); sheet contents not opened |
| TLS-033 | Remove invoice | Details → Remove → confirm | Invoice removed, history line, file deleted | PASS | File URL returns 404 afterwards |
| TLS-034 | Removed invoice no longer offered | After TLS-033 open "Earlier versions" | No dead link | FAIL | "Earlier versions (1)" keeps an Open link to the deleted file (404). See DEF-11 |
| TLS-035 | Update image / Replace PDF from details | Use the buttons in the details drawer | New file uploaded | NOT RUN (time) | Upload path itself proven by TLS-010 |
| TLS-036 | Mark Active again | Kebab → Mark Active | Status ACTIVE | NOT RUN (time) | |
| TLS-037 | Persistence after reload | Reload `/assets` | QA rows as saved | PASS | |

### Library (`/library`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| TLS-040 | Page loads | Open `/library` | Tiles, 5 tabs, Issued list; `libraries`, `categories`, `stats`, `loans`, `books` all 200 | PASS | Loans and books are loaded once with `size=500` and filtered in the browser |
| TLS-041 | Stat tiles | Compare tiles with tabs | Books/Titles, Available, Issued · Due this week, Overdue agree | PASS | 22/7, 10, 9 · 3, 2; "3 due this week" = 1 due today + 2 in next 7 days |
| TLS-042 | Header menu by tab | Open menu on Issued/Catalog vs Libraries tab | Issue Book + Add Title; on Libraries: Issue Book, Create Library, Categories | PASS | |
| TLS-043 | Create Library: validation | Create Library → submit empty; max books 0 | "Give the library a name.", "Choose the location…", "Enter 1 or more." | PASS | Server also rejects `maxBooks:0`, `maxDays:999` (422) |
| TLS-044 | Create Library | Name `QA Library`, location Library Demo - Kochi Centre, 1 book, 7 days | Toast with rules, row in Libraries tab | PASS | DB `libraries.id=10` |
| TLS-045 | Library Settings (edit) | Kebab → Settings → rename, max books 2 | "Library updated", row shows new rules | PASS | |
| TLS-046 | Deactivate library | Kebab → Deactivate → confirm | INACTIVE, toast | PASS | DB `status=0` |
| TLS-047 | Open Library (scope) | Kebab → Open Library | Scope switches to that library, Issued tab, tiles 0 | PASS | Banner "Inactive: books cannot be issued" |
| TLS-048 | Categories: add | Categories → `QA Category` → Add | Row added, toast | PASS | Add disabled while empty |
| TLS-049 | Categories: duplicate | Add `QA Category` again | Error | PASS | "The category "QA Category" already exists." |
| TLS-050 | Categories: rename | Rename → Save | Renamed | PASS | |
| TLS-051 | Categories: deactivate / activate | Deactivate, Activate | Status flips, toasts | PASS | |
| TLS-052 | Add Title: validation | Add Title → submit empty | Title, author, value, library, code errors | PASS | |
| TLS-053 | Add Title: duplicate Library Code | Code `DEMO-CAL-001` in Demo Library 1 | Server error shown on the field | PASS | "Library Code DEMO-CAL-001 is already used by …" (409) |
| TLS-054 | Add Title with 2 copies | `QA Test Book`, code `QA-CAL-001`, 2 copies | Title in catalog, copies `-C1`, `-C2`, tiles +2 books | PASS | 24 books / 8 titles / 12 available |
| TLS-055 | Issue Book: unknown code | Issue Book → `NOSUCHBOOK-XYZ` → Find | "Not found" message | PASS | |
| TLS-056 | Issue Book: find by code | `QA-CAL-001` → Find | Title card, copy C1 picked, lending rule text | PASS | |
| TLS-057 | Issue: student of another library | Search `Faris` | Listed as "Not allowed · Uses Demo Library 2" | PASS | |
| TLS-058 | Issue: student at the limit | Pick Lib Demo Asha Menon (holding 3 of 3) → Issue | Refused | PASS | "Student already holds maximum 3 books." (409) |
| TLS-059 | Issue: due date after the maximum | Due 25 Dec 2026 (max 12 Dec) | Refused | PASS | Server message shown as toast |
| TLS-060 | Issue: due date in the past | Due 20 Nov 2026 | Refused | PASS | "The due date cannot be in the past." |
| TLS-061 | Issue to a demo student | Lib Demo Dev Anand, due 5 Dec → Issue Book | Loan created, tiles Available −1 / Issued +1 | PASS | DB `library_loans.id=29`; a second scripted click was refused by the server ("already with Lib Demo Dev Anand") |
| TLS-062 | Extend due date | Kebab → Extend Due Date → Approve | Due +7 days, status EXTENDED | PASS | 5 Dec → 12 Dec |
| TLS-063 | Extend beyond the allowed number | Extend again | Blocked with reason | PASS | Button disabled, "already been extended 1 time…" |
| TLS-064 | Student History drawer | Kebab → Student History | Counters, current holdings, past loans, Open Student 360 | PASS | Shows "Extend" on a loan with no extension left (dialog then refuses); cosmetic |
| TLS-065 | Book History drawer | Kebab → Book History | Details, copy table, who has taken it | PASS | |
| TLS-066 | Return Book | Kebab → Return Book → Mark Returned | Toast, row leaves Issued, tiles back | PASS | |
| TLS-067 | Overdue block rule | Scope Demo Library 2, issue DEMO-ANX-002 to Lib Demo Faris Ali (1 overdue) | Refused | PASS | "…has an overdue book. It must be returned before another is issued." |
| TLS-068 | Issued tab search | `Asha`, mobile `7004000002`, nonsense | 3 rows, 1 row, empty state | PASS | |
| TLS-069 | Overdue & Due tab | Open tab | Sections Overdue (2), Due Today (1), Due in next 7 days | PASS | |
| TLS-070 | Overdue export | Export | `library-overdue-and-due-<date>.csv` | PASS | Columns incl. Days Overdue |
| TLS-071 | History tab + status filter | History → Returned | Closed loans only | PASS | "Returned" also returns the Damaged closure; there is no Damaged/Missed option |
| TLS-072 | History export | Export | `library-history-<date>.csv` with the filtered rows | PASS | 5 rows + header |
| TLS-073 | Library scope dropdown | Pick Demo Library 2 - Calicut Annex | Tabs, tiles and lists scoped | PASS | 5 books · 2 titles, Issued 2 |
| TLS-074 | Catalog filters | Category Physics; search `Verma`, `QA-CAL` | Matching titles | PASS | Availability "None Available" not checked on its own |
| TLS-075 | Add Copies | Kebab → Add Copies → 1 | `QA-CAL-001-C3` added | PASS | 0 copies is blocked (no message captured) |
| TLS-076 | Edit Title | Rename, value −5 then 300 | Negative rejected, then saved | PASS | |
| TLS-077 | Mark copy damaged | Book History → Mark on C2 → Damaged + note | Copy DAMAGED, leaves available count | PASS | |
| TLS-078 | Delete Title | Kebab → Delete Title → Delete | Removed from catalog, loan history kept | PASS | Tiles back to 22/7/10; History still lists the QA loan |
| TLS-079 | Sorting of loan and catalog tables | Click sortable headers | Order changes | NOT RUN (time) | Headers are marked sortable |
| TLS-080 | Mark Missed / deposit charge | Mark an issued copy missed | Charge recorded | NOT RUN (time) | |

### Offline Attendance (`/offline-attendance`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| TLS-090 | Page loads | Open route | Today's list from `attendance-record/daily` (200), URL gets `?from&to` | PASS | 19 rows today (13 present, 6 absent), all from the signage demo batches |
| TLS-091 | Header menu content | Open round menu | Notify Parents, Notification Log, Download Monthly Report, Calendar View, Attendance Mapping, Attendance Capture Locations | PASS | |
| TLS-092 | Date preset: Yesterday | Date button → Yesterday | 27 Nov list, URL updated | PASS | 25 rows incl. Offline Demo batch |
| TLS-093 | Custom range | Select date or range → 16 Nov to 28 Nov → Apply | Range list | PASS | 249 rows (193 P / 56 A) |
| TLS-094 | Range longer than 92 days | 1 Jun to 28 Nov → Apply | Blocked in the picker | FAIL | Picker accepts it; server answers 422 and the page shows "Unable to load attendance — Pick a range of at most 92 days" with Retry. See DEF-06 |
| TLS-095 | Status filter | Absent | Only absent rows | PASS | 56 |
| TLS-096 | Location filter | Demo Calicut Center - Ground Floor | Only that location, persisted in URL (`location=14`) | PASS | 66 rows, one batch |
| TLS-097 | User type filter | Instructors | Empty list (no data) | PASS | |
| TLS-098 | Batch multi-select filter | Pick a batch | List narrows | NOT RUN (control did not respond to scripted clicks) | |
| TLS-099 | Search | `Meera`, `5628`, `9103` | Rows of that student (name, ID, biometric ID) | PASS | 11 rows each |
| TLS-100 | All / Present / Absent tabs | Click Absent | Absent rows, `status=absent` in URL | PASS | |
| TLS-101 | Pagination | Next | "Showing 51 to 66 of 66" | PASS | |
| TLS-102 | Export CSV | Export List → Export as CSV | `offline_attendance_<from>_to_<to>.csv` with every filtered row | PASS | 66 rows + header |
| TLS-103 | Export PDF | Export List → Export as PDF | Print document with title, filter line, totals, rows | PASS | Document generated (67 `<tr>`); browser print dialog not seen |
| TLS-104 | Tick boxes only where a parent can be told | Absent tab, 16–28 Nov | Boxes on absences of the last 7 days that are not already notified | PASS | 21–27 Nov un-notified rows have a box; notified rows show "Parent notified · Offline Demo Teacher Priya" |
| TLS-105 | Notify Parents button disabled with nothing ticked | Look at the button | Disabled | PASS | |
| TLS-106 | Notify from ticked rows, to the confirm step | Tick Farhan 27 Nov → Notify Parents (1) | Confirm dialog naming the student | BLOCKED (outbound) | Dialog reached and cancelled. Text reads "these 1 student" (DEF-08) |
| TLS-107 | Notify Parents from the menu, to the preview step | Menu → Notify Parents → 27 Nov → Demo Offline - Calicut Morning → Preview | Absentee list and count | BLOCKED (outbound) | Preview lists 4 students incl. 3 already notified; see DEF-07 |
| TLS-108 | Notification Log | Menu → Notification Log; search `Joel`; date filter | Log rows, filters work, empty state | PASS | 3 notifications of 27 Nov |
| TLS-109 | Monthly report CSV | Menu → Download Monthly Report → pick batch → CSV | `monthly_attendance_2026-11.csv` | PASS | 6 students; Anu 11 working / 7 P / 4 A / 63.6 %, consistent with the day list |
| TLS-110 | Monthly report PDF | Same → Download Monthly Report | Print document | PASS | Generated with legend and per-day grid; print dialog not seen |
| TLS-111 | Monthly report criteria options | Open Criteria | All Instructors, All Staff, All Mentors, All Students, Students - Batchwise | PASS | Only batchwise exercised |
| TLS-112 | Calendar: selection limit | Menu → Calendar View → pick 6 students | Limit message at 5 | PASS | "You can select up to 5 people." |
| TLS-113 | Calendar grid | Show Calendar | Month grid with present/absent dots per person | PASS | 27 Nov dots match the day list |
| TLS-114 | Calendar day details | Click 27 | Per-person status with in/out times | PASS | |
| TLS-115 | Calendar PDF, Back, Cancel | Download PDF, Back, Cancel | Print document; returns to picker; closes | PASS | |
| TLS-116 | Console clean while using Calendar | Watch console | No React errors | FAIL | "Cannot update a component (OfflineAttendancePage) while rendering a different component (CalendarViewModal)". See DEF-09 |
| TLS-117 | Cross-links | Menu → Attendance Mapping; Attendance Capture Locations | Navigate to the two screens | PASS | |

### Attendance Mapping (`/attendance-mapping`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| TLS-120 | Page loads | Open route | Table of mappings, menu: Add Mapping, Back to Attendance | PASS | 8 rows at start; no search box on this screen |
| TLS-121 | Add Mapping: submit disabled until complete | Open form | Add Mapping disabled | PASS | |
| TLS-122 | Add Mapping: student picker | Type `Offline Demo Farhan`, pick | Student chip with ID and batch | PASS | |
| TLS-123 | Add Mapping: duplicate biometric ID | ID `9101` (used by Rahul) at Calicut | Refused | PASS | "This Biometric ID is already mapped to Offline Demo Rahul" |
| TLS-124 | Add Mapping: non-numeric biometric ID | ID `abc` | Rejected (hint says "e.g. 10001") | FAIL | Saved as `abc`. See DEF-05 |
| TLS-125 | Add Mapping: expiry in the past | Access Expires → On a date → 1 Jan 2026 | Rejected | FAIL | Saved; row shows expiry "01 Jan 2026 11:59 pm" and status ACTIVE. See DEF-04 |
| TLS-126 | Add Mapping (happy path) | Farhan, Calicut, `9106`, Never | Row ACTIVE "by Amith CS" | PASS | DB `attendance_mapping.id=41` |
| TLS-127 | Same ID for same person twice | Submit twice | Second refused | PASS | "already mapped to this person at this location" |
| TLS-128 | Revoke | Kebab → Revoke → Revoke Access | Status REVOKED with time and staff name | PASS | Revoked key can be mapped again |
| TLS-129 | Filters | Status Revoked / Active; User type Instructor; Location; Batch | Lists narrow; empty state | PASS | |
| TLS-130 | Edit expiry of an existing mapping | Look for an edit action | Expiry editable | NOT RUN (no such action in the UI) | The API has `PUT /attendance-mapping/{id}`; the row menu only offers Revoke |
| TLS-131 | Back to Attendance | Menu → Back to Attendance | `/offline-attendance` | PASS | |

### Attendance Capture Locations (`/attendance-capture-location`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| TLS-135 | Page loads | Open route | List of mappings, audience filter | PASS | 4 demo rows |
| TLS-136 | Add form controls | Menu → Add Mapping | Audience tabs, subject search, locations, auto-notify select | PASS | Notify options: Do not auto-notify, 7pm, 1pm, first class started |
| TLS-137 | Add capture location for a batch | Batch Library Demo - NEET 2027 A, location Library Demo - Calicut Centre, Save Mapping | Row created | FAIL | 422 "The subject id field must be a string." Nothing saved. See DEF-01 |
| TLS-138 | Add for Instructors / Mentors / Users | Same with the other audiences | Row created | NOT RUN (time) | Instructors and mentors also have numeric IDs, so the same failure is expected (inferred) |
| TLS-139 | Edit a capture location | Row → Edit → change → Update Mapping | Saved | FAIL | In this dev build the dialog opens with the subject blank and Update Mapping permanently disabled. See DEF-03. The API itself accepts the edit (`PUT` → 200 by curl) |
| TLS-140 | Remove a capture location | Row → Remove → confirm | Row removed | PASS | Done on a row created by API for the test |
| TLS-141 | Audience filter | Batches | Only batch rows | PASS | |
| TLS-142 | Auto-notify actually notifies | Set "Notify at 7pm" and wait | Parents notified at 7 pm | NOT RUN (outbound; and see DEF-02) | No scheduler or command reads `notifySchedule` |

### Digital Signage (`/digital-signage`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| TLS-150 | Overview loads | Open route | Tabs; counters from `dashboard`; branches list; live-alert banner | PASS | 6 screens, 0 online, 7 published · 2 draft, 1 alert live. Page has no round header menu |
| TLS-151 | Media tab empty state | Media | "No files in the Bunny.net /digital-signage folder yet." | PASS | Expected after the zone switch. No Refresh button (deliberate) |
| TLS-152 | Upload: unsupported type | Upload → `qa.txt` | Message, Upload disabled | PASS | "Unsupported file type…" |
| TLS-153 | Upload image | Upload → small PNG → UPLOAD | 201, card appears with Open link | PASS | `POST /admin/signage/bunny/upload` 201; file served from `test-crispr-learn.b-cdn.net` |
| TLS-154 | Upload time shown correctly | Look at the new card | "just now" | FAIL | Shows "5h ago". See DEF-15 |
| TLS-155 | Saved-as name preview | Compare "Will be saved as …" with the stored name | Same | FAIL | Different UUID prefix. See DEF-16 (cosmetic) |
| TLS-156 | Delete media | Card trash → DELETE | File removed from Bunny and list | PASS | Warns that loops using it will show a placeholder; deletion of an in-use file is allowed |
| TLS-157 | New loop: targeting | New loop → name `QA Loop`, tick only Demo Reception TV, Published | Loop created, editor opens | PASS | Card shows "only Demo Reception TV" |
| TLS-158 | New loop: required name / end before start | Submit empty; end date before start | Blocked with a message | NOT RUN (inconclusive) | Form did not submit in either case, but no message was captured |
| TLS-159 | Slide: Simple Text | Add → title, text, 10 s | Clip added | PASS | Duration 0 is blocked |
| TLS-160 | Slides: live blocks | Add Live Class Board, Class Schedule, Attendance Summary, AI Highlights | Added with no setup | PASS | |
| TLS-161 | Slide: Simple Image | Add → submit without image; then pick uploaded PNG | "Pick an image…"; then added | PASS | |
| TLS-162 | Slide: Silent Video Loop | Add | Needs a video from the library | NOT RUN (no video uploaded) | Empty-library hint and "Pick a video…" validation seen |
| TLS-163 | Slide: Animated Branding | Add → kit Crispr Learning (Demo), theme Ocean, Logo Reveal | Added | PASS | Without a kit the form does not submit |
| TLS-164 | Slide: Testimonials | Add → submit empty; then one review + review link | "Add at least one review."; then added | PASS | A non-URL review link is blocked |
| TLS-165 | Slide: Topper Hall of Fame | One rank holder | Added | PASS | |
| TLS-166 | Slide: Countdown | Submit without target; then target 1 May 2027 09:00 | "Pick the target date and time."; then added | PASS | |
| TLS-167 | Save changes | Save changes | 10 clips saved (`POST …/items` ×n, `reorder`) | PASS | Header "10 slides · 2m 25s" |
| TLS-168 | Player API: wrong pairing code | `POST /api/system/signage/player/pair` with code `0000` | 401 | PASS | "Wrong pairing code." |
| TLS-169 | Player API: pair | Pair `DEMOCAL1` / `2468` | `screen_token` + screen | PASS | |
| TLS-170 | Player API: screen payload | `GET /player/screens/DEMOCAL1` with Bearer token | Screen, loops for this screen and time, alerts, refresh seconds | PASS | Loops: Welcome to Crispr, Welcome to Crispr (copy), Demo All-day Board, Demo Reception Welcome, QA Loop. QA Loop carried all 10 slides with live data (attendance 9 of 14 = the day list), image URL, kit, entries, countdown target `2027-05-01T03:30:00Z` |
| TLS-171 | Player API: no / foreign token | No token; QA screen token on DEMOCAL1 | 401; 403 | PASS | |
| TLS-172 | Loop preview | Loop kebab → Preview | Player-like preview, Pause / Restart / Close | PASS | Live blocks show only an icon and the block name (see findings) |
| TLS-173 | Targets & schedule | Turn off All day, 18:00 → 09:00, save | Overnight window saved | PASS | Card "6:00 PM – 9:00 AM (next day)" |
| TLS-174 | Play earlier / later | Kebab actions | Order number changes | PASS | |
| TLS-175 | Duplicate loop | Kebab → Duplicate | "QA Loop (copy)" as draft | PASS | |
| TLS-176 | Unpublish | Unpublish | DRAFT | PASS | No confirm; toast "no longer plays" |
| TLS-177 | Clip edit / duplicate / delete | Select a clip, use its three icon buttons | Edited; +1 clip; −1 clip | PASS | Icon buttons have no title or aria-label |
| TLS-178 | Set Fixed Duration | 5 s → APPLY | Every clip 5 s (50 s total) | PASS | |
| TLS-179 | Discard / leave with unsaved changes | Discard; Back | Draft reverted; "Discard unsaved changes?" prompt | PASS | |
| TLS-180 | Drag to reorder clips | Drag a clip | Order changes | NOT RUN (drag could not be simulated reliably) | |
| TLS-181 | Delete loop | Kebab → Delete → confirm | Loop removed | PASS | Both QA loops deleted |
| TLS-182 | Loops filter | Draft | Only drafts | PASS | |
| TLS-183 | New alert: scoped, saved without sending | New alert → `QA Alert`, Warning, branch Demo Signage - Calicut Centre → Save without sending | Card NOT SENT | PASS | Branch left empty means every branch, so it was always set |
| TLS-184 | Send alert now | Send now | ON SCREENS; player returns it | PASS | Player `alerts` contained QA Alert within seconds. No confirmation before sending |
| TLS-185 | Stop alert | Stop | STOPPED; player `alerts` empty | PASS | |
| TLS-186 | Edit / delete alert | Edit title; Delete → confirm | Updated; removed | PASS | |
| TLS-187 | Scheduled alert (start and end time) | Create with a window | SCHEDULED, ends by itself | NOT RUN (time) | |
| TLS-188 | Register screen: validation | Register → submit empty | Name and branch required | PASS | "Pick the branch where the TV sits." |
| TLS-189 | Register screen | `QA Screen`, branch Demo Signage - Calicut Centre, code `QASCRN1`, pairing `1357`, default loop QA Loop | Row + pairing-code dialog | PASS | Duplicate `screen_code` is refused by the API (checked by curl, not in the form) |
| TLS-190 | Pairing code dialog | Set code `ab`; set `2468`; Random; set `97531` | Length rule; code replaced each time | PASS | "Use 4 to 8 letters or digits." |
| TLS-191 | Pairing reflected in the list | Pair the screen through the player API, look at the Screens tab | "TV paired" | FAIL | Stays "No TV paired" until the page is reloaded. See DEF-17 |
| TLS-192 | Restart player | Kebab → Restart player | Toast; player `restart_token` changes | PASS | 0 → 1795885634 |
| TLS-193 | Edit screen | Rename | Row and player payload updated | PASS | |
| TLS-194 | Unpair TV | Kebab → Unpair TV → confirm | "No TV paired"; old token rejected | PASS | 401 "Invalid screen token" (done for QA screen and DEMOCAL1) |
| TLS-195 | Remove screen | Kebab → Remove → confirm | Row removed, code reusable | PASS | |
| TLS-196 | Screens filters | Status Online; branch | Lists narrow; "No screens match your filters." | PASS | |
| TLS-197 | Open player | Kebab → Open player | Opens `/player/<code>` | PASS | URL only; player page not part of this area |
| TLS-198 | Branding kit: create with logo | New kit → name, tag line, keyword, logo PNG → CREATE | Kit card; logo uploaded | PASS | Logo goes to the same `/digital-signage` Bunny folder and shows up in Media |
| TLS-199 | Branding kit: edit / delete | Edit name; Delete → DELETE | Updated; removed | PASS | Delete prompt is a different, non-dialog component from the rest of the console |
| TLS-200 | Old schedules tab | Open tab | Legacy schedule list | PASS | One schedule "test"; "New schedule" is still offered. Create / edit not run |

### Forms (`/forms`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| TLS-210 | Page loads | Open route | 7 fixed forms + Forms Set table; `forms`, `forms/sets` 200 | PASS | Menu: Create Set, View Submission by Candidate |
| TLS-211 | Search | `hostel`, `EXAM_RESULTS`, nonsense | By name or ID; "No Forms Found" | PASS | Search does not filter the sets table |
| TLS-212 | Create Set: validation | Create Set → submit empty | "Set name is required.", "Choose at least one form for the set." | PASS | The second message stays visible after forms are chosen (cosmetic) |
| TLS-213 | Create Set | `QA Forms Set` with Digital Privacy Consent + Exam Results Consent | Row with 2 forms | PASS | DB `form_sets.id=8` |
| TLS-214 | Dispatch set: recipient picker | Kebab → Dispatch All Forms → search `Forms Demo` | Students listed; those without a 10-digit mobile flagged | PASS | "Nothing is sent from here." No mail / message code in the Forms module |
| TLS-215 | Dispatch set and read the shareable links | Tick 2 demo students → Share with 2 | Per-person links for each form, Copy Message, WhatsApp | PASS | Links `https://forms.crisprlearning.com/submission?id=<FORM>&key=<key>`; DB `form_dispatches` 181, 182 … |
| TLS-216 | Copy Message | Copy Message | Message with both links on the clipboard, toast | PASS | |
| TLS-217 | WhatsApp button | WhatsApp | Opens `wa.me/91<mobile>?text=…` | PASS | URL only; nothing sent |
| TLS-218 | Shared counters | Back on the list | "Shared with" grows | PASS | Digital Privacy 13 → 14, Exam Results 0 → 2 |
| TLS-219 | View Recipients List | Form kebab → View Recipients List; status filter | Shared / submitted / pending counts, per-row Copy / View | PASS | |
| TLS-220 | Preview Form | Form kebab → Preview Form | Opens the public preview | PASS | Opens `https://forms.crisprlearning.com/preview?id=…` (external site, not loaded) |
| TLS-221 | Check Submissions | Form kebab → Check Submissions; search | Submission list, search works | PASS | |
| TLS-222 | View one submission | View | Answers, signature, other forms from the same number | PASS | |
| TLS-223 | Download submission PDF | Download PDF | PDF blob | PASS | 89 KB `%PDF-` |
| TLS-224 | Switch to another form of the same person | "Other forms from this number" → View | Dialog shows that form | FAIL | Body switches to Admission Form, title still "Submission — Exam Results Consent". See DEF-20 (cosmetic) |
| TLS-225 | View Submission by Candidate | Menu → search `Aditi Menon` → pick | Every form sent and submitted, View / Download per form | PASS | 6 forms, 5 submitted, 1 pending |
| TLS-226 | Edit Set | Kebab → Edit Set → rename | Updated | PASS | |
| TLS-227 | Delete Set | Kebab → Delete Set → Cancel, then Delete Set | Kept; then removed, shares stay | PASS | Recipients still show the set name |
| TLS-228 | Dispatch a single form | Form kebab → Dispatch Form | Same dialog for one form | NOT RUN (time) | |

### Feedback Summary (`/feedback-summary`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| TLS-235 | Page loads | Open route | Summary tiles + list; `feedback/summary`, `feedback/list` 200 | PASS | 37 entries |
| TLS-236 | Tile "last received" | Read the tiles | Date of the latest review | FAIL | Three titles with reviews show "No submissions yet". See DEF-18 |
| TLS-237 | Tile drill-down | Click "Plant Kingdom (Demo)" | List narrows to that title; click again clears | PASS | 10 rows, "Showing Course reviews titled …" |
| TLS-238 | Tile paging | Next tiles | Next group | PASS | 2 / 2 |
| TLS-239 | Search | `diagrams`, nonsense | 6 rows; "No Feedbacks Found" | PASS | |
| TLS-240 | Filters drawer: type | Course, Live Class, Quiz | 37, 0, 0 | PASS | All data is type Course |
| TLS-241 | Filters drawer: Search In | Title / Student name / Student email / Remarks | Search limited to that field | NOT RUN (time) | Options present |
| TLS-242 | Sorting | Date, Student headers | Order changes | PASS | Rating order checked on the API only (`sortBy=rating`) |
| TLS-243 | Pagination | Next | "Showing 21 to 37 of 37" | PASS | |
| TLS-244 | Export | Export List to CSV | `feedback-<date>.csv`, all filtered rows | PASS | 37 rows; first column "Submitted At (UTC)" |
| TLS-245 | Tiles heading matches order | Compare heading with request | "Recent sessions" ordered by recency | FAIL | Request is `sortBy=rating&sortOrder=DESC`. See DEF-19 (cosmetic) |

### Survey Dashboard (`/survey-dashboard`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| TLS-250 | Page loads | Open route | Survey list from `survey/list` (200) | PASS | 3 surveys |
| TLS-251 | Status filter | Active / Paused / Recalled | Lists narrow | PASS | |
| TLS-252 | Responses filter | Has responses / No responses | 101, 100 / 102 | PASS | |
| TLS-253 | Audience filter | Registered / Enrolled / Selected Batches | 102 / none / 101, 100 | PASS | No option for "Selected Courses" although surveys can target courses |
| TLS-254 | Search | `Personal`, nonsense | 2 rows; "No Surveys Found" | PASS | |
| TLS-255 | Target batches popup | Click "1 Batches" | Batch names | FAIL | Shows "Batch #8". See DEF-23 |
| TLS-256 | View Responses (drill-down) | Kebab → View Responses | Summary line, rating card, response table, `?id=` in URL | PASS | |
| TLS-257 | Responses: search | Student name, nonsense | 1 row; empty state | PASS | |
| TLS-258 | Responses: date filter | From 1 Jul 2026 | 0 responses, summary follows | PASS | |
| TLS-259 | Responses: inverted date range | From after To | Refused with a message | PASS | Not blocked client-side, but the server message is shown ("The date to field must be a date after or equal to date from.") |
| TLS-260 | Responses: export | Export to CSV | `survey_<id>_responses.csv` | PASS | Dates are UTC with no label while the screen shows IST. See DEF-24 |
| TLS-261 | Create Survey: required option text | 3 questions, Multi Select with empty options → Create | Error | PASS | "All options in Question 3 must be filled." |
| TLS-262 | Create Survey: deadline in the past | Strict Deadline 1 Jan 2026 | Error | PASS | Server: "closesAt must be a future Unix timestamp." |
| TLS-263 | Create Survey | `QA Survey`, one demo batch, deadline 31 Dec 2026, Text + Star Rating + Multi Select | "Survey Created", row Live | PASS | Survey 103, `audienceBatchIds:[59]`. No notification code in the Survey module |
| TLS-264 | Preview Survey Form | Kebab → Preview Survey Form | Read-only preview of settings and questions | PASS | |
| TLS-265 | Pause / Resume | Kebab → Pause Survey; Resume Survey | Status changes, toasts | PASS | Paused badge reads "Completed" (DEF-22) |
| TLS-266 | Recall | Kebab → Recall Survey | Confirmation, then recalled | FAIL | Recalled at once with no confirmation; it cannot be resumed. See DEF-21 |
| TLS-267 | Status wording | Compare filter options with badges | Same words | FAIL | Filter: Paused / Recalled; badges: Completed / Revoked. See DEF-22 |
| TLS-268 | Time window shows the year | Read "Closes …" | Year visible | FAIL | "Closes 21 Sept, 09:54 am" is September 2032. See DEF-25 (cosmetic) |

### Login Attempts (`/login-attempts`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| TLS-275 | Page loads | Open route | List from `login-attempts` (200); no Refresh button | PASS | 6 numbers |
| TLS-276 | App filter | Students / Parents | 2 / 4 | PASS | |
| TLS-277 | Blocked filter | Blocked (0) | Empty state | PASS | Count becomes "Blocked (1)" after a block |
| TLS-278 | Search | Mobile, name, nonsense | 1 row each; "No login attempts found" | PASS | Footer reads "1 of 1 numbers" |
| TLS-279 | Block: cancel then confirm | Block on the demo parent → Cancel; Block → Block | Unchanged; then Blocked "by staff until unblocked" | PASS | API row `status: blocked, blockedBy: staff` |
| TLS-280 | Unblock | Unblock | Can sign in again | PASS | No confirmation; status then reads "Unblocked by staff" |
| TLS-281 | Link to the student | Click the linked student name | Student 360 | PASS | `/student-360?id=5573` |

### Mobile App Settings (`/mobile-app-settings`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| TLS-285 | Page loads | Open route | Versions, sliders, login methods, journeys; `public/app/metadata`, `preparation-journey/list` 200 | PASS | |
| TLS-286 | Version policy validation | Edit Version Policy → latest `abc`; latest 1.0.0 / minimum 2.0.0 | Blocked | PASS | Second case: "The minimum supported version cannot be newer than the latest version." |
| TLS-287 | Save a version policy | Save valid values | Saved | NOT RUN (global setting that was empty; not a demo or QA record) | |
| TLS-288 | Disable PIN Login | Click → confirm dialog | Confirmation shown | NOT RUN (global setting) | Dialog reached and cancelled |
| TLS-289 | Slider: URL validation | Add Slider with `not-a-url` | Blocked | PASS | |
| TLS-290 | Slider: add, edit, remove | Add `QA Slide`; edit; remove (confirm) | Public metadata follows each step | PASS | Removed again; an unreachable image URL is accepted |
| TLS-291 | Country: duplicate code | Add `QA Land` with `+91` | Error | PASS | "Each country code can be listed only once." |
| TLS-292 | Country: add, edit OTP mode, remove | `+999`; switch to WHATSAPP; remove (confirm) | Saved; removed | PASS | Removed again |
| TLS-293 | Journey: required year | Add Journey → submit | "Year is required." | PASS | |
| TLS-294 | Journey: add | IAT, 2031, 15 Jun 2031 | Row Active | PASS | Nick name is read-only (IAT → IISER, NEST → NISER, fixed in the page) |
| TLS-295 | Journey: duplicate | Add IAT 2031 again | Rejected | FAIL | Second identical journey saved. See DEF-26 |
| TLS-296 | Journey: edit to Completed + Dates Unsure | Edit | Leaves "Active only"; date shown as "June, 2031" | PASS | |
| TLS-297 | Journey list filter | Show All / Show Completed Only | Lists follow | PASS | |
| TLS-298 | Journey: delete | Delete | Confirmation, then removed | FAIL | Removed at once without confirmation. See DEF-27 |

### Branding Stage (`/branding-stage`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| TLS-300 | Page loads | Open route | Full-screen branding of the first active kit, no console chrome | PASS | "Crispr Learning (Demo)"; `signage/branding-kits` 200 |
| TLS-301 | `?theme=` | `?theme=ocean` | Ocean gradient | PASS | |
| TLS-302 | `?scene=` and scene rotation | `?scene=word_cloud`, wait | Starts on that scene, rotates | NOT RUN (pane hidden; animation timers do not advance in a background page) | Text stayed on the Welcome scene for 10 s |
| TLS-303 | Unknown `?kit=` | `?kit=doesnotexist` | Message or fallback | PASS | Silently falls back to the first active kit |

## Workflows

### 1. Assets
1. Add Asset with empty form → 7 field errors. Bad GSTIN and put-to-use before invoice date are each rejected.
2. Filled `QA Test Tablet` (Devices, Demo Assets - Calicut Center, ₹10,000 + ₹1,800 GST, 20 %, UPI), attached a PNG photo and a PDF invoice → saved as **A020**; photo and invoice uploaded to the Bunny test zone and both URLs open (200). (A scripted double submit also created A021.)
3. Details drawer shows every field, image, invoice and history. Current value ₹9,435.64 "calculated" = 11,800 − 11,800 × 20 % × 1.0019 years.
4. Edit: renamed to `QA Test Tablet (edited)`, depreciation 10 %, manual current value → saved; the list marks the value with `M`. A manual value far above the invoice total was accepted (DEF-10).
5. Mark Inactive on A021 (cancel first, then confirm) → INACTIVE; tiles 16 active / 5 inactive.
6. Ticked A020, A021, A004 → Generate QR PDF → `Assets_QR_2026-11-28.pdf`, "3 stickers on 1 A4 page".
7. Export CSV (21 rows, filters line "None") and Excel (.xlsx) both produced.
8. Remove invoice on A021 → file gone from storage (404) but still linked under "Earlier versions" (DEF-11).

### 2. Library
1. Libraries tab → Create Library `QA Library` (Kochi, 1 book, 7 days) → created; later edited to 2 books and deactivated.
2. Categories → `QA Category` added, duplicate refused, renamed, deactivated and reactivated.
3. Catalog → Add Title `QA Test Book`, code `QA-CAL-001`, 2 copies in Demo Library 1 - Calicut Main (duplicate code refused first) → tiles 24 books / 8 titles / 12 available.
4. Issue Book → found by code → student of another library "Not allowed"; student holding 3 of 3 refused by the server; due date past the maximum and in the past refused.
5. Issued to **Lib Demo Dev Anand**, due 5 Dec → tiles 11 available / 10 issued; row in Issued tab "by Amith CS".
6. Extended once (→ 12 Dec, EXTENDED); a second extension is blocked.
7. Returned → row leaves Issued, appears in History as RETURNED, tiles back to 12 / 9.
8. Overdue case: Demo Library 2 has "no new book while one is overdue"; issuing to Lib Demo Faris Ali (1 overdue) is refused with a clear message.
9. Stat tiles checked at each step; Overdue & Due tab sections add up to the "Due this week" figure.
10. Clean-up: copy C2 marked damaged, one copy added, title edited, then the title deleted (history kept).

### 3. Offline attendance
1. Attendance Mapping → Add Mapping for **Offline Demo Farhan** (the demo student with no biometric ID) at Demo Calicut Center - Ground Floor: `9101` refused (belongs to Rahul); `9106` saved and ACTIVE. On the way, `abc` and a past expiry date were both accepted (DEF-05, DEF-04) and those two mappings were revoked.
2. Attendance Capture Locations → Add Mapping for a batch → **fails with 422** (DEF-01). The row was created by API to continue: Edit is unusable in this build (DEF-03); Remove works.
3. Day list: Today (19 rows), Yesterday (25), 16–28 Nov (249). Location, status, user type and search filters, tabs, pagination and both exports work. A range over 92 days is refused by the server (DEF-06).
4. Calendar View for 5 demo students, November 2026: dots per day match the list; day details show in/out times; PDF document generated.
5. Monthly report for Demo Offline - Calicut Morning: CSV and PDF generated; working days, present, absent and % agree with the day list.
6. Notify Parents walked to the confirm step in both entry points and cancelled (BLOCKED (outbound)). Notification Log lists the 3 seeded notifications.

### 4. Digital signage
1. Media → uploaded `qa-signage-test.png` (201); card shows "5h ago" (DEF-15).
2. Loops → New loop `QA Loop`, only Demo Reception TV (DEMOCAL1), published.
3. Added one slide of every type except video: Simple Text, Live Class Board, Class Schedule, Attendance Summary, AI Highlights, Simple Image (the uploaded PNG), Animated Branding (demo kit), Testimonials, Topper Hall of Fame, Countdown → Save changes → 10 slides, 2 m 25 s. Silent Video Loop not added (no video in the library).
4. Player API: `POST /api/system/signage/player/pair` `{screen_code: DEMOCAL1, pairing_code: 2468}` → `data.screen_token` + screen. `GET /api/system/signage/player/screens/DEMOCAL1` with `Authorization: Bearer <token>` → `server_time`, `refresh_seconds: 30`, `screen` (name, location 24 "Demo Signage - Calicut Centre", 1920x1080 landscape, Asia/Kolkata), `loops` (5 loops incl. QA Loop with its 10 items and resolved data), `loop` (first loop), `alerts: []`, `restart_token`, `config_version`.
5. Alerts → `QA Alert` (Warning, Demo Signage - Calicut Centre) saved without sending → Send now → player `alerts` contains it (title, message, severity `warning`, `audio_enabled: false`, `start_time`) → Stop → player `alerts: []`. Edited and deleted afterwards.
6. Screens → registered `QA Screen` (default loop QA Loop), reset its pairing code, paired it through the player API, Restart player (restart token changed), Edit, Unpair (token rejected), Remove. DEMOCAL1 was unpaired again at the end.
7. Clean-up: both QA loops, QA kit, the two uploaded files deleted.

### 5. Forms
1. Create Set `QA Forms Set` (Digital Privacy Consent + Exam Results Consent).
2. Dispatch All Forms → 2 demo students → "Shared" dialog lists each person's own link per form on `forms.crisprlearning.com`, with Copy Message and WhatsApp (wa.me) helpers. Nothing is sent by the console.
3. View Recipients List shows 2 shared / 1 submitted / 1 pending for Exam Results Consent.
4. View Submission by Candidate → Aditi Menon (Forms Demo): 6 forms, 5 submitted, each with View and Download PDF.
5. Set renamed and then deleted; the shares remain.

### 6. Surveys / feedback
1. Feedback: tiles, tile drill-down, tile paging, search, type filter, sort, pagination and CSV export all work on 37 entries.
2. Surveys: status, responses and audience filters and search work. View Responses shows the summary, rating average, table, search, date filter and CSV export.
3. Created `QA Survey` for one demo batch; preview; pause / resume (on a second QA survey); recall.

## Defects

### Status on 2 December 2026

| Defect | Outcome |
|---|---|
| DEF-01 | Fixed. Batches, instructors and mentors all save; an instructor and a mentor with the same id no longer collide (migration `2026_12_10_100003`). |
| DEF-02 | Removed, per the owner: capture locations no longer offer or store auto-notify (handled at batch level). The column stays in the database, unused. |
| DEF-03 | Fixed. The Edit dialog keeps the subject and can be saved. |
| DEF-04 | Fixed. A past expiry is refused; a lapsed mapping shows and filters as Expired. |
| DEF-05 | Fixed, per the owner: Biometric ID takes digits only. One existing non-numeric ID (id 39, revoked) is left in place. |
| DEF-06 | Fixed. The picker keeps the range within 92 days and says so. |
| DEF-07 | Fixed. The preview leaves out students already notified and says how many; only offline batches are offered. The server already skipped them on send. Nothing was sent. |
| DEF-08 | Already fixed before this pass. |
| DEF-09 | Fixed. |
| DEF-10 | Fixed. A manual value above the total invoice amount is refused; equal is allowed. The "M" after the amount was a "manual" badge and now reads "manual". |
| DEF-11 | Fixed. A removed invoice shows "File removed", not a dead link. |
| DEF-12 | Already fixed before this pass (Escape closes the top-most drawer). |
| DEF-13 | Already fixed before this pass. |
| DEF-14 | Fixed. One request for two clicks in the same tick. |
| DEF-15 | Fixed. Bunny times are read as UTC and shown in India time. |
| DEF-16 | Fixed. The server names the file, so the dialog no longer guesses a name; the success message shows the stored name. |
| DEF-17 | Fixed. The Screens list re-reads on tab change and when the window regains focus. |
| DEF-18 | Fixed. The last-received time is read from the ratings themselves. |
| DEF-19 | Fixed. Most recent first. |
| DEF-20 | Fixed. |
| DEF-21 | Fixed. Recall and Pause ask first. |
| DEF-22 | Fixed. Live / Paused / Recalled everywhere. |
| DEF-23 | Fixed. Batch names come from the API, with inactive and missing batches marked. |
| DEF-24 | Fixed. Survey and feedback CSVs use India time, labelled "(IST)". |
| DEF-25 | Fixed. The year is shown when it is not the current one. |
| DEF-26 | Fixed. A duplicate exam and year is refused; no live duplicates exist. |
| DEF-27 | Fixed. |

Also fixed on this pass: the survey responses date filter used UTC day bounds; it now uses India days, matching the screen and the CSV.

**DEF-01 · Major · Attendance Capture Locations: cannot add a mapping for a batch**
Steps: `/attendance-capture-location` → Add Mapping → Batches → pick any batch → pick a location → Save Mapping.
Expected: row created. Actual: toast "Failed to Save — The subject id field must be a string."; nothing saved.
Evidence: `POST /api/admin/attendance-default-location/add` → 422 `{"fields":{"subjectId":["The subject id field must be a string."]}}`. Same body by curl with `"subjectId":73` fails, with `"subjectId":"73"` succeeds.
Suspected: `src/pages/DefaultAttendanceLocationPage.jsx:615` sends `subjectId: subject.id` (a number); `crispr-api/app/Modules/Attendance/Http/Requests/StoreAttendanceDefaultLocationRequest.php:23` requires `'string'`. Instructors and mentors (numeric IDs) are expected to fail the same way (inferred, not run).

**DEF-02 · Major · Auto-notify options on capture locations do nothing (inferred from code)**
The Add dialog offers "Notify at 7pm", "Notify at 1pm", "Notify once the First Class at Center Started". In `crispr-api`, `notifySchedule` / `NOTIFY_7PM` etc. appear only in the model, the two request classes and the two services that store and return the value; `routes/console.php` schedules nothing and `app/Console/Commands` holds only `DbSnapshotCommand`. So no job sends these notifications. Also, the Edit dialog has no auto-notify control, so the value cannot be changed after creation. Not exercised end to end (outbound).

**DEF-03 · Minor (dev build) · Capture Location Edit dialog opens blank and cannot be saved**
Steps: Row → Edit. Actual: the batch / person name is empty and "Update Mapping" stays disabled whatever is changed.
Cause: `DefaultAttendanceLocationPage.jsx:524-530` clears `subject` in an effect guarded by a `firstRun` ref; under React StrictMode (`src/main.jsx:14`) the effect runs twice on mount, so the second run clears the subject. Observed in the dev build only; a production build does not double-run effects, so it should work there (inferred, not verified). The API edit works (`PUT …/18` → 200).

**DEF-04 · Minor · Attendance Mapping accepts an access expiry in the past and shows it as Active**
Steps: Add Mapping → Access Expires "On a date" → 1 Jan 2026 → Add Mapping.
Actual: saved; row shows expiry "01 Jan 2026 11:59 pm" with status ACTIVE (the status filter has an "Expired" value). DB: `attendance_mapping.id=40`, `accessExpiryAt=1767292199999`. The date input has no `min`.

**DEF-05 · Minor · Biometric ID accepts any text**
Steps: Add Mapping with Biometric ID `abc`. Actual: "Biometric ID abc mapped successfully." (DB id 39). Hint says "e.g. 10001". Server rule is `string|max:64` (`StoreAttendanceMappingRequest.php:19`), so this may be intended; the form gives no guidance either way.

**DEF-06 · Minor · Offline Attendance date picker allows a range the server refuses**
Steps: Select date or range → 1 Jun to 28 Nov → Apply. Actual: list replaced by "Unable to load attendance — Pick a range of at most 92 days." (`GET …/daily?dateFrom=2026-06-01&dateTo=2026-11-28` → 422). The picker shows "Up to 92 days" but does not enforce it.

**DEF-07 · Minor · Notify Parents (menu) preview counts parents who were already notified, and lists online batches**
Steps: Menu → Notify Parents → 27 Nov 2026 → Demo Offline - Calicut Morning → Preview.
Actual: 4 absentees and "Notify Parents (4)", although the day list and the Notification Log show Anu, Joel and Sana as already notified that day; the row-tick flow hides those. Whether the server skips them on send was not verified (BLOCKED (outbound)). The batch list also includes online batches.

**DEF-08 · Cosmetic · "The parents of these 1 student will get an absence message."** (row-tick confirm dialog).

**DEF-09 · Minor · React warning from the Calendar View**
Console: "Cannot update a component (`OfflineAttendancePage`) while rendering a different component (`CalendarViewModal`)". A state update of the page is made during the modal's render.

**DEF-10 · Minor · Asset manual current value is not sanity-checked**
Steps: Edit asset (total ₹11,800) → Enter manually → 99999 → save. Actual: saved (`currentValueOverride=9999900`), shown as `₹99,999M` and added to the "Current Value" tile. `validateDraft` in `src/lib/assetModel.js` only rejects empty / negative.

**DEF-11 · Minor · Removed invoice is still linked under "Earlier versions"**
Steps: Details → Invoice → Remove → confirm (the dialog says the file is deleted and cannot be recovered). Actual: "Earlier versions (1)" appears with an Open link to the deleted file; the URL returns 404. `src/components/assets/AssetDetailDrawer.jsx:299-312`.

**DEF-12 · Minor · Asset drawers do not close on Escape**
Verified with a real Escape key press on the Asset details drawer; there is no Escape handler in `src/components/assets/*.jsx` (so the Add / Edit drawer behaves the same; inferred). Backdrop click and × work.

**DEF-13 · Minor · Round header actions menu closes when clicked after hover (all screens that use it)**
Steps: move the mouse onto the round button (menu opens), then click it. Actual: `aria-expanded` goes true → false. `src/components/HeaderActions.jsx:76` toggles on click regardless of the hover-open state.

**DEF-14 · Minor · Asset form has no guard against a second submit in the same tick**
Two `click()` calls in one script tick produced two assets (A020, A021: two `POST /admin/asset/add`). `saving` is React state, so the second submit handler still sees `false`. Only reproduced by script; a human double-click was not tested. Library issue and attendance mapping were protected by server-side duplicate checks in the same test.

**DEF-15 · Minor · Signage Media shows a wrong age for files ("5h ago" right after upload)**
Bunny returns `"LastChanged":"2026-11-28T17:00:36.171"` (UTC, no zone); `src/lib/bunnyStorageApi.js:130` passes it on and it is parsed as local time (IST), 5 h 30 min off.

**DEF-16 · Cosmetic · Upload dialog's "Will be saved as …" name is not the stored name**
Preview `8b017b39-…_28112026_qa-signage-test.png`; stored `fc600e01-…_28112026_qa-signage-test.png`.

**DEF-17 · Minor · Screens list does not pick up pairing changes until reload**
After `POST /player/pair` succeeded for a screen, the Screens tab kept "No TV paired" (and the row menu lacked the paired-only actions) until the page was reloaded. There is no refresh control and the list is not re-fetched on tab change.

**DEF-18 · Minor · Feedback tiles say "No submissions yet" for titles that have reviews**
"Live Class by RK …" (2 reviews), "Integration by MBK" (1), "Molecular Biology by Amith" (2). `GET /admin/feedback/summary` returns `"totalCount":2,"lastSubmissionAt":0` for them; the page maps 0 to "No submissions yet" (`FeedbackSummaryPage.jsx:31`). Backend value is wrong; the list shows these reviews dated May 2026.

**DEF-19 · Cosmetic · "Feedback on Recent Sessions" is ordered by rating** (`summary?sortBy=rating&sortOrder=DESC`).

**DEF-20 · Cosmetic · Forms submission dialog keeps the old form name in its title** after "Other forms from this number → View" (title "Submission — Exam Results Consent", body "Admission Form · v2.0").

**DEF-21 · Minor · Survey "Recall Survey" runs without confirmation**
One click recalls the survey ("no longer visible to users"); a recalled survey has no Resume. Pause also has no confirmation (reversible).

**DEF-22 · Minor · Survey status wording differs between filter and badge**
Filter: Active / Paused / Recalled. Badges: Live / Completed (paused) / Revoked (recalled).

**DEF-23 · Minor · Survey "Target Batches" popup shows "Batch #8" instead of a name** (survey 101, `audienceBatchIds:[8]`; the batch is not in the loaded batch list).

**DEF-24 · Minor · Survey responses CSV uses UTC without saying so**
CSV `"2026-06-17 21:23"`; screen "18 Jun 2026, 02:53 am". (The feedback CSV labels its column "(UTC)".)

**DEF-25 · Cosmetic · Survey time window omits the year** ("Closes 21 Sept, 09:54 am" for `closesAt=1979353478`, i.e. 2032), so it reads as a past date next to a "Live" badge.

**DEF-26 · Minor · Mobile App Settings accepts duplicate preparation journeys** (IAT 2031 added twice, two rows).

**DEF-27 · Minor · Preparation journey Delete has no confirmation** (slider and country removal do ask).

Data oddities seen (existing rows, not created by QA; listed for the owner, not counted as defects): asset A001 has purchase date 19 Jan 2038 (looks like a 32-bit overflow value); Attendance Mapping rows for user ID 61 show "—" as the name; the seeded revoked mapping 9100 shows a revoke time earlier than its mapped time; Login Attempts has a parent with mobile "+91 343434"; Forms shows more submissions than shares for some forms (86 vs 29 for Admission Form).

## Demo / mock / placeholder findings

- `src/lib/digitalSignageStore.js`: no mock or sample data. Every list and mutation goes through `signageApi.js`. The "demo/mock" hits are (a) two stale comments at lines 566 and 580 ("the current upload modal mocks an entry", "Fallback for the existing mock-upload UX"): `createMedia()` without a `File` just throws "Pick a file to upload."; (b) `createBranch` / `updateBranch` / `deleteBranch` (lines 333-338) are stubs that throw "Branch CRUD lives in the Locations module"; nothing in the page calls them. Hard-coded option pools: `RESOLUTIONS`, `TRANSITIONS`, `SEVERITIES`, `CONTENT_TYPES` (labels, icons, colours), `LEGACY_CONTENT_TYPES`, `WEEKDAYS`, and a short list of preferred time zones.
- `src/pages/DigitalSignagePage.jsx`: no fake data. Points to report: (a) `PreviewSurface` (≈ lines 2090-2125) renders real content only for Simple Text, image / video and Animated Branding; Live Class Board, Class Schedule, Attendance Summary, AI Highlights, Testimonials, Topper Hall of Fame and Countdown are previewed as an icon plus the block name, so the admin preview is a placeholder for 7 of the 11 slide types (the player API does return real data for them); (b) `ContentTypeCard` (line 2064) still has a "Coming soon" disabled state, but every card is rendered with `enabled`; (c) line 150 uses `Date.now() + Math.random()` only as a toast id; (d) the Media tab and the image / video pickers read the Bunny folder `/digital-signage` directly (`/admin/signage/bunny/*`), not the `signage_media` table, so "media recorded against the old zone" simply does not appear.
- Signage "Old schedules" tab is a legacy feature that still offers "New schedule"; loops now carry their own targets and time window.
- Attendance Capture Locations auto-notify choices are stored but not acted on (DEF-02).
- Attendance Capture Locations page header menu item is labelled "Add Mapping" (same label as the Attendance Mapping screen).
- Forms: recipient links and Preview Form use `config('forms.public_url')`, default `https://forms.crisprlearning.com` (`crispr-api/config/forms.php:14`); with the local database these production-domain links carry keys minted locally. Set `FORMS_PUBLIC_URL` per environment.
- Forms "Dispatch" records the share and shows links; it sends nothing (by design, stated in the dialog).
- Mobile App Settings: journey types and nick names are fixed in the page (`MobileAppSettingsPage.jsx:23`: IAT → IISER, NEST → NISER). Slider illustration is a pasted URL, with no upload and no check that the image loads.
- Signage loop / survey / feedback pages have no round header menu; their actions are buttons inside the page (Create Survey, New loop, Upload …).
- Library loads open loans and the catalog once with `size=500` and filters in the browser; beyond 500 rows the lists would be incomplete (inferred from the request, not tested).
- Player payload: the Live Class Board for a branch screen includes live classes that have no batch (`batches: []`, e.g. "Test Me"), i.e. classes not tied to that branch.

## Data created

Left in the local database (all recognisable as QA):
- Assets: **A020** `QA Test Tablet (edited)` (active, manual current value ₹99,999, with photo and invoice in the Bunny test zone) and **A021** `QA Test Tablet` (inactive, photo only). Assets cannot be deleted from the UI.
- Library: library `QA Library (edited)` (id 10, inactive, no batches), category `QA Category Renamed` (id 10, active, no titles), one closed loan (id 29, Lib Demo Dev Anand, returned) of the deleted title `QA Test Book v2`.
- Attendance mapping for Offline Demo Farhan (ID 5631): `9106` active (id 41), plus revoked `9106` (id 40) and `abc` (id 39).
- Forms: 4 share records (`form_dispatches`, set id 8, now deleted) for Aditi Menon (Forms Demo) and Akhil Nambiar (Forms Demo) on Digital Privacy Consent and Exam Results Consent.
- Surveys: `QA Survey` (103) and `QA Survey 2` (104), both recalled, 0 responses.
- Login Attempts: demo parent "Parent of Arjun Menon (Demo)" was blocked and unblocked; status now reads "Unblocked by staff".
- Demo signage screens DEMOCAL1 was paired through the player API and unpaired again (any earlier player session on it must pair again).

Created and removed again: QA loop + copy, QA alert, QA screen, QA branding kit, 2 signage files, capture-location rows 17 and 18 (API), QA forms set, QA book title and copies, QA slider, QA country, 2 QA preparation journeys.
