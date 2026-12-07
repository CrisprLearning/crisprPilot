# QA: Support, Messaging and Marketing

Tested on 28 Nov 2026 (IST) against the real local backend (`http://127.0.0.1:3004`, database `crispr_learning`) from
`http://127.0.0.1:5173`, signed in as the shared super admin. Screens covered: `/support` (Inbox, Open Tickets, Reports),
`/whatsapp-bot` (Settings, Menu & Rules, Admin Numbers, Resources, Logs), `/email-templates` (Templates, Sent Emails),
`/messenger`, `/social-posts`, `/web-content-manager`.

Totals: **187 cases: 153 PASS, 21 FAIL, 5 BLOCKED, 8 NOT RUN.** 22 defects: 0 Blocker, 4 Major, 12 Minor, 6 Cosmetic
(several FAIL rows point at the same defect, for example the four "no refresh" rows all map to SUP-D02).

Important context for readers:

- The local database holds **real contacts** (WhatsApp threads with real numbers, broadcast campaigns with 1,469 to 5,876
  recipients, real bot admin numbers and the production bot menu). Every write below was done on demo rows
  (`9190000002xx`, `9190000006xx`, "Demo ...") or on `QA ...` records.
- No email, push, SMS, WhatsApp or social post left the machine. WhatsApp is not configured locally
  (`connection.canSend = false`), Instagram and Facebook are "Not connected". All email / broadcast send buttons were left
  unpressed.
- One tool action was refused by the session's safety classifier: a "Send to Customer" reply on a demo **mobile-app**
  ticket (the student would read it in the app). That case is BLOCKED.
- One mistake of mine, already undone: while scripting the row menu on Menu & Rules I saved the text
  "QA rule reply v2 edited" into the reply of the real option **"Courses Offered" (id 6)**. I restored the original text
  with `PATCH /admin/whatsapp-bot/options/6` from a snapshot taken before testing; a field-by-field comparison of all
  options against the snapshot is identical. See "Data created".

## Re-test, 2 December 2026

Re-ran every case that was FAIL or BLOCKED on 28 Nov, in the browser at `http://127.0.0.1:5173` against the local API,
signed in as the shared super admin (own tab, 01:15 to 01:45 IST). Inbound traffic was produced with
`php artisan whatsapp-bot:simulate` on demo numbers (every bot reply printed `not delivered: not_configured`); the email
log refresh used one QA row inserted into `email_logs` and deleted afterwards. Nothing was sent: no support reply, no
Retry, no broadcast (the confirmation was opened and closed with "Back to editing"; only `campaigns/preview` and
`campaigns/email-preview` were called), no email. **Verdict: every fix that could be exercised holds.** Re-run 26:
**now PASS 19, still FAIL 0, BLOCKED 6, N/A (owner decision) 1, not re-run 0.** The six BLOCKED are the five outbound /
unconfigured-channel cases from 28 Nov plus SUP-174, whose save is now held (by design, SUP-D15) until the four real
CR0004 duplicate mappings are removed, which I may not touch. Two new small defects (SUP-D23, SUP-D24).

| Case | 28 Nov | 2 Dec | Notes |
|---|---|---|---|
| SUP-009 | FAIL | PASS | Thread 919000000612: "hello" above the bot welcome; "QA resolution reply" above "Ticket TKT-2026-00030 marked Resolved" |
| SUP-013 | FAIL | PASS | Both failed replies (QA reply 1, QA resolution reply) show "Not delivered" + Retry after a reload; tooltip "WhatsApp did not accept this reply, so the customer has not received it." Retry not pressed |
| SUP-027 | FAIL | PASS | Composer > Internal Note Only > "QA retest composer note 0212" > Add Internal Note: POST `tickets/30/notes` 201; after reload "Internal note by Amith CS: QA retest composer note 0212 / Not visible to customer" is in the thread |
| SUP-029 | FAIL | PASS | "RESOLUTION" badge on "QA resolution reply: issue fixed." after reload |
| SUP-035 | FAIL | PASS | Demo Fathima (919000000613) > Track as Ticket > real Esc key: modal closes. No ticket created |
| SUP-036 | FAIL | PASS | Inbox open on 919000000613; `simulate 919000000613 "QA retest 0212 inbound 2"`: thread moved to the top and the message appeared in the open conversation within ~2 s of the check starting (a few seconds after the command). Sounds not listened to |
| SUP-037 | FAIL | PASS | On Open Tickets, simulated a message on 919000000611, clicked Inbox: Demo Anjali 01:30 was the top row at once |
| SUP-038 | FAIL | N/A (owner decision) | SUP-D17 "Kept as is": bot lines still read "You: ..." |
| SUP-047 | FAIL | PASS | Rows newest-first by "Last Message At" (30 Nov, 28 Nov, 27 Nov 03:23, 03:21, 02:50, 26 Nov 05:13 pm ...); every column header is a sort button, Last Message At `aria-sort=descending`. Sort by User Name works but see SUP-D23 |
| SUP-054 | FAIL | PASS | Open on TKT-2026-00032 > real Esc: drawer closes |
| SUP-055 | FAIL | PASS | Open Tickets left open; `simulate ... "5"` then a query on 919000000613: TKT-2026-00032 row appeared after ~9 s, tab count 15 to 16 |
| SUP-113 | FAIL | PASS | "abc": empty table plus "The log is searched by mobile number. Type digits only, for example 9190000 00611 or the last few digits." |
| SUP-124 | FAIL | PASS | Logs open; simulated "QA retest 0212 log refresh" on 919000000611: row appeared after ~12 s with no interaction |
| SUP-142 | FAIL | PASS | Sent Emails open; inserted QA row id 135 (`status failed`, subject "QA retest 0212 log refresh", no send): row appeared after ~12 s. Row deleted afterwards |
| SUP-145 | FAIL | PASS | "30 Nov 2026, 04:06", "9 Jun 2026, 09:07", "23 May 2026, 15:06" |
| SUP-147 | FAIL | PASS | Morning A + Evening B: "14 students in the selected batches, each counted once." |
| SUP-152 | FAIL | PASS | Form starts with no audience and no channel. Subject "QA retest preview only", body `Hello {{name}}, QA test only.`, Email > Send Broadcast opened "Confirm the broadcast": audience (both batches), 14 students, Email, "Now", personalised preview "Hello Aarav Nair (Demo), QA test only.", buttons "Back to editing" / "Send now to 14 students". Closed with Back to editing; no campaign POST |
| SUP-153 | BLOCKED (outbound) | BLOCKED (outbound) | Walked to the confirm step above and stopped |
| SUP-157 | BLOCKED (outbound) | BLOCKED (outbound) | Retry Failed Recipients not opened (real recipients) |
| SUP-171 | FAIL | PASS | Header "Web Content Manager" with description "The courses a new student is enrolled in automatically, and the discount codes used at checkout."; title "Crispr Pilot - Web Content Manager"; picker offers courses and test series only ("books and merchandise cannot be given on sign-up") |
| SUP-172 | FAIL | PASS | Inputs show 2026-12-31 (x3), 365, 2027-01-09, 2026-01-31, 365 |
| SUP-174 | FAIL | BLOCKED (real duplicate rows) | Added Demo IISER Course 2027 with 30 days > Save Changes: toast "One Mapping Per Course: IAT 2026 - Exclusive 1 Year Course is listed 4 times." No request. The old "Set the validity for ..." refusal is gone, and the code writes "365 D" / dd-mm-yyyy back (`storedValidity`), but a save cannot be done until staff remove mappings 35/37/38/39, which are real data. Not saved; page reloaded |
| SUP-182 | FAIL | PASS | Valid Until input has `min=2026-12-02`; 1 Jan 2020 blocked by the browser ("Value must be 02/12/2026 or later."); API `POST /admin/voucher/add` with `validityUntil 01-01-2020` answers "Valid Until is in the past. Choose today or a later date." TEST123 and lapsed SPECIAL codes show EXPIRED |
| SUP-050 | BLOCKED (outbound) | BLOCKED (outbound) | App-ticket reply to a student not sent |
| SUP-135 | BLOCKED (outbound) | BLOCKED (outbound) | Send Email not pressed (live email token) |
| SUP-169 | BLOCKED (channel) | BLOCKED (channel) | `GET /admin/social-posts/channels`: Instagram and Facebook `available:false` |

Still open:

- None of the 28 Nov defects whose cases were re-run still fails. SUP-D17 stays as the owner decided. SUP-D04's save path
  could not be exercised end to end (SUP-174, see above).
- **SUP-D23 (Cosmetic) Open Tickets "Sort by User Name" puts "Amith CS" first.** Steps: Support > Open Tickets > click the
  User Name header. Expected: names in order. Actual: "Amith CS", "..", "Anonymous", "Crisprite", "Demo Anjali", ...
  The first row is TKT-2026-00002 (`mobile "0"`), whose shown name is not the value the server sorts on
  (`sort=customerName`). Evidence: request `tickets?page=1&size=25&status=OPEN&sort=customerName`, first item id 2.
- **SUP-D24 (Minor) Messenger batch picker stays open over the form.** Steps: Compose Broadcast > Multi Selected Batches >
  open "Select batches..." > tick two batches > press Esc, then click where the Subject field is. Expected: Esc (or the
  click) closes the list and the click lands in Subject. Actual: Esc does not close the list; it covers the Subject field,
  so the click ticked "Demo IAT 2026 - Concluded" (count went 14 to 19) and the typed subject was lost. Only a click
  outside the list closes it. The confirmation step names the batches, so nothing would go out unseen.

Data created in this re-test:

- Note "QA retest composer note 0212" on ticket TKT-2026-00030 (thread 919000000612), shown in the thread as an internal line.
- Simulated inbound messages and their bot replies (all not delivered): 919000000613 "QA retest 0212 inbound 1",
  "... inbound 2", "5", "QA retest 0212: please help with my fee receipt"; 919000000611 "QA retest 0212 inbound while on
  tickets tab", "QA retest 0212 log refresh". The first simulate on 919000000613 ran without `--name`, so its two rows
  (chatbot_messages 1153, 1154) were stored as "Student"; I set them back to "Demo Fathima". Demo Fathima's thread is now
  in human mode.
- Ticket **TKT-2026-00032** (WhatsApp, Demo Fathima 919000000613, IN_PROGRESS, opened by the bot simulation).
- `email_logs` id 135 (QA row, never sent): inserted and deleted.
- No voucher, mapping, campaign, social post or template was created or saved.


### Changes after the re-test (2 December 2026)

| Item | Outcome |
|---|---|
| SUP-D23 | Open Tickets sorts by the name the row shows (customer name, else "Anonymous", else who raised the ticket). |
| SUP-D24 | Messenger's batch picker closes on Escape and pushes the Subject field down instead of covering it. |

## Second re-test, 2 December 2026

Re-run at about 02:45 IST on 2 Dec in the browser (own tab, `127.0.0.1:5173`, local API, super admin). The first re-test had no case still failing, so this pass covered the two new defects SUP-D23 and SUP-D24, which are also the two "Changes after the re-test" rows. Both now pass. The six BLOCKED cases (SUP-050, 135, 153, 157, 169, 174) stay blocked for the same reasons (outbound, channel not connected, real duplicate mappings) and were not re-opened. Nothing was sent: the broadcast form was left at the draft stage and only GET requests to `messenger/campaigns` were made. **Checked 2, PASS 2, still FAIL 0, BLOCKED 0, N/A (owner decision) 0.**

| Item | Before | Now | Notes |
|---|---|---|---|
| SUP-D23 (User Name sort) | FAIL (Cosmetic) | PASS | Support > Open Tickets > real click on "Sort by User Name": request `tickets?page=1&size=25&status=OPEN&sort=customerName`, header `aria-sort=ascending`. 16 rows in order: "..", Amith CS, Anonymous, Crisprite, Demo Anjali, Demo Arjun Nair, … Sahana Sukumar, Teejaa, ρꪖ𝘳ꪊ. TKT-2026-00002 (Amith CS) now sorts where its shown name belongs. Second click: `sort=-customerName`, `descending`, exact reverse |
| SUP-D24 (batch picker over Subject) | FAIL (Minor) | PASS | Compose > Target Audience "Multi Selected Batches" > open "Select batches..." > ticked Contacts Demo - Morning Batch and Weekend Batch ("2 items selected", "2 students …"). With the list open it is in the page flow (`.msg-multiselect-dropdown`, `position: static`) and the Subject input sits below it, not under it. Real Escape key closed the list; the compose form stayed open. A real click on Subject then typing "QA retest2 subject" put the text in Subject; selection still 2. Reopened and Escape again: closes, subject and selection kept. Send not pressed |

Still open: nothing from this pass. No new defects.

Data created (second re-test): none. The draft broadcast (two demo batches, subject "QA retest2 subject") was left unsent and discarded by leaving the page.

## Test cases

Result legend: `PASS`, `FAIL` (see the defect id), `BLOCKED (reason)`, `NOT RUN (reason)`.

### Support: Inbox (`/support`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| SUP-001 | Page loads | Open `/support` | Title "Support Tickets", description, tabs Inbox / Open Tickets (count) / Reports, thread list, no console errors | PASS | Calls `threads`, `associates`, `tickets?size=1&status=OPEN`. All 200. No header actions menu on this page |
| SUP-002 | Thread list matches API | Compare the first page with `GET /admin/support/threads?page=1&size=10&sort=-lastUpdate` | Same threads, same order, "Page 1 of N" from `meta.totalPages` | PASS | 122 threads, 13 pages at start |
| SUP-003 | Search (debounced) | Type "Demo Arjun" in the search box | One request with `search=Demo+Arjun`, one row, "Page 1 of 1" | PASS | |
| SUP-004 | Assignee filter | Pick "Demo Support Meera", then "Unassigned", then "All Assignees" | List narrows to that assignee; pager updates | PASS | Meera: 3 threads, Unassigned: 12 pages, All: 13 pages |
| SUP-005 | Show Pending Only | Tick the checkbox | Only threads waiting for a reply | PASS | 10 pages; request carries `pendingOnly=true` |
| SUP-006 | Pagination | Next, then Prev | Page 2 of 13, back to 1; Prev disabled on page 1 | PASS | |
| SUP-007 | Open a thread | Click "Demo Rahul" | Messages load, URL gets `?id=919000000612`, header shows name, BLOCK, Track as Ticket, Reply | PASS | |
| SUP-008 | Deep link | Reload `/support?id=919000000612` | Same thread opens | PASS | |
| SUP-009 | Message order | Open a thread whose user message and bot reply share a second | Oldest first, user message above the bot reply to it | FAIL | SUP-D05 |
| SUP-010 | Reply button state | Open the composer with no text | "Send Message" disabled | PASS | |
| SUP-011 | Quick template | Composer > "Insert Quick Template..." > Greeting | Text inserted in the composer | PASS | Six templates, hard-coded in the page (see placeholder findings) |
| SUP-012 | Send a reply (demo WhatsApp thread) | Type "QA reply 1: ..." > Send Message | `POST .../threads/{id}/messages` 201, bubble appears with time | PASS | DB/API: message 1122, `intent SUPPORT_REPLY`, `adminName Amith CS` |
| SUP-013 | Delivery failure is shown | Same reply, WhatsApp not configured; the API answers `"delivery":"failed"` | The agent is told the customer did not receive it | FAIL | SUP-D01 |
| SUP-014 | Track as Ticket: title prefilled | Click "Track as Ticket" | Modal with title = last customer message (80 chars), Assignee, Tag, Initial Status "Draft" | PASS | |
| SUP-015 | Track as Ticket: required title | Clear the title > Create Ticket | "Title is required.", no request | PASS | |
| SUP-016 | Track as Ticket: create | Title "QA Ticket: resources not received", description, Unassigned > double-click Create Ticket | One POST 201, audit line "Ticket TKT-... raised", "View Active Ticket" appears | PASS | TKT-2026-00030; one POST despite the double click |
| SUP-017 | Ticket panel | Click "View Active Ticket" | Code, status, assignee, tag, created date, original issue, follow-up notes | PASS | |
| SUP-018 | Note: empty | Leave the note box empty | "Add Internal Note" disabled | PASS | |
| SUP-019 | Note: add | Type "QA internal note 1" > Add Internal Note | POST notes 201, note listed with author and time, counter (1) | PASS | |
| SUP-020 | Assign | Assignee dropdown > Demo Support Meera | PATCH 200, audit line "Reassigned Unassigned → Demo Support Meera" | PASS | DB `assigneeId 14` |
| SUP-021 | Tag | Tag dropdown > Technical Issue | PATCH 200, tag shown on the panel and in the list ("IN PROGRESS - TECHNICAL ISSUE") | PASS | |
| SUP-022 | Status: Draft to In Progress | Status dropdown > In Progress | PATCH 200, audit line, badge changes | PASS | |
| SUP-023 | Status: Resolve | Status dropdown > Resolved | PATCH 200, badge RESOLVED, notes locked ("Reopen the ticket to add notes") | PASS | No confirmation before resolving |
| SUP-024 | Status: Reopen | Status dropdown > In Progress | PATCH 200, notes enabled again | PASS | |
| SUP-025 | Priority | Look for a priority field on the ticket | n/a | NOT RUN (no such field) | Tickets carry assignee, tag and status only |
| SUP-026 | Composer: internal note mode | Reply > "Internal Note Only" > type > Cmd+Enter | Note saved on the ticket, not sent to the customer | PASS | POST notes 201 |
| SUP-027 | Composer note survives reload | Reload the thread after SUP-026 | The "Internal note by ..." line is still in the thread | FAIL | SUP-D13 |
| SUP-028 | Send as Resolution | Reply > tick "Send as Resolution and Close Ticket" > type > Cmd+Enter | Button reads "Send & Close Ticket"; reply sent, note recorded, ticket RESOLVED | PASS | DB: status RESOLVED, `resolvedByName Amith CS`, `resolutionMessageId 1128`, `noteCount 3` |
| SUP-029 | Resolution badge after reload | Reload the thread | The resolution message keeps its "Resolution" badge | FAIL | SUP-D06 |
| SUP-030 | Block: cancel | BLOCK > Cancel | Dialog closes, nothing changes | PASS | |
| SUP-031 | Block: confirm | BLOCK > Block | Header says "... is Blocked currently", UNBLOCK shown, Reply hidden | PASS | |
| SUP-032 | Unblock | UNBLOCK > Unblock | BLOCK and Reply return | PASS | |
| SUP-033 | Ticket history link | Click "Support Tickets (1)" | Modal lists the thread's tickets with status, assignee, date | PASS | |
| SUP-034 | Student profile modal | Click the name on a mobile-app thread | Profile modal, "Open Student 360" | NOT RUN (the link exists only for app threads; none in the inbox) | `SupportPage.jsx:1115` |
| SUP-035 | Escape closes the Track as Ticket modal | Open the modal > Esc | Modal closes | FAIL | SUP-D07 |
| SUP-036 | New inbound message appears without reload | Leave the Inbox open, simulate an inbound WhatsApp message, wait 20 s | The thread moves to the top | FAIL | SUP-D02 |
| SUP-037 | New inbound appears after a tab switch | Switch to Open Tickets and back to Inbox | Inbox refetches | FAIL | SUP-D02. Only a filter, search or page change refetches |
| SUP-038 | Preview text of the list | Look at the thread rows | Customer text plain, staff text prefixed "You:" | FAIL | SUP-D17 (bot and system lines are also "You:") |

### Support: Open Tickets tab

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| SUP-039 | Tab loads | Click "Open Tickets" | URL `?tab=tickets`, table of DRAFT + IN_PROGRESS tickets | PASS | 13 rows = API `status=OPEN` total |
| SUP-040 | Status segments | Open / Draft / In Progress / Resolved / All | Counts add up | PASS | Draft 4 + In Progress 9 = Open 13; Open 13 + Resolved 16 = All 29; all equal to the API totals |
| SUP-041 | Source filter | WhatsApp, Mobile App | 24 + 5 = 29 | PASS | |
| SUP-042 | Tag filter | Escalation | 4 | PASS | API `tag=Escalation` 4 |
| SUP-043 | Assignee filter | Demo Support Meera, Unassigned | 6 and 16 | PASS | API 6 and 16 |
| SUP-044 | Search | "QA Ticket", "TKT-2026-00030", "919000000612" | One row each | PASS | |
| SUP-045 | Empty state | Search "zzzznomatch" | "No Tickets Match. Clear a filter or change the search." | PASS | |
| SUP-046 | Pagination | All > Next > Previous | "Showing 26–29 of 29", then "1–25 of 29" | PASS | |
| SUP-047 | Row order and sorting | Read the "Last message at" column top to bottom | Newest first, or sortable columns | FAIL | SUP-D14 |
| SUP-048 | Open an app ticket | Open on TKT-2026-00024 (Demo Student Biju) | Drawer with conversation, internal follow-ups, assign / tag / status | PASS | |
| SUP-049 | App ticket: internal note | Type "QA app-ticket internal note" > Add Internal Note | Note listed, counter (2) | PASS | |
| SUP-050 | App ticket: reply to the student | "Send to Customer" > type > send | Reply added to the conversation | BLOCKED (outbound: refused by the session classifier, the student reads it in the app) | Composer placeholder "Reply to the student. They will see this in the app." and a disabled send button on empty text were seen |
| SUP-051 | Open a WhatsApp ticket | Resolved > Open on TKT-2026-00030 | Drawer with notes, "Open WhatsApp Conversation", resolved-by line | PASS | |
| SUP-052 | Reopen from the drawer | Status > In Progress | Ticket IN PROGRESS, tab count 13 to 14, notes enabled | PASS | |
| SUP-053 | Open WhatsApp Conversation | Click the button | Switches to Inbox with the thread open | PASS | |
| SUP-054 | Escape closes the ticket drawer | Open a drawer > Esc | Drawer closes | FAIL | SUP-D07 (backdrop click and X work) |
| SUP-055 | New ticket appears without reload | Leave the tab open, let the bot open a ticket, wait | Row appears | FAIL | SUP-D02. No auto-poll; leaving the tab and coming back does refetch (verified: "Last message at" went 10:24 pm to 10:42 pm) |
| SUP-056 | Tab count stays current | Resolve / reopen a ticket from the Inbox | Count changes | PASS | 13, 14, 13, 14 as expected |

### Support: Reports tab

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| SUP-057 | Month report | Reports > Month 2026-11 > Generate Report | Summary tiles, By Type / Source / Status, ticket table | PASS | 13 requests |
| SUP-058 | Numbers reconcile | Add the breakdowns; compare with the DB | Totals match | PASS | Resolved 4 + Pending 9 = 13; types 3+2+2+2+2+1+1 = 13; sources 8+5 = 13; statuses 6+4+3 = 13; DB has 13 tickets created in Nov 2026 IST |
| SUP-059 | Filter: tag | Escalation | 2 | PASS | |
| SUP-060 | Filter: status | Resolved | 4, 100% resolved | PASS | |
| SUP-061 | Filter: assignee | Demo Support Meera | 5 | PASS | Tickets 19, 22, 23, 24, 30 |
| SUP-062 | Filter: source | Mobile App | 5 | PASS | |
| SUP-063 | Financial year | Financial year > FY 2026–27 > Generate | 29 requests | PASS | 15 resolved + 14 pending = 29 = all tickets |
| SUP-064 | Custom range: missing date | Custom > clear From > Generate | "Pick both dates." | PASS | |
| SUP-065 | Custom range: reversed | From 20 Nov, To 10 Nov > Generate | "The From date is after the To date." | PASS | |
| SUP-066 | Single day | 28 Nov to 28 Nov | 1 ticket (TKT-2026-00030) | PASS | |
| SUP-067 | Empty period | Jan 2020 | Zero tiles, "No Tickets In This Period" | PASS | |
| SUP-068 | Excel export | Click "Excel (.xlsx)" | An .xlsx download | PASS | `Support_Report_2026-11-01_to_2026-11-28.xlsx`, 18.8 KB blob (download intercepted, file not opened) |
| SUP-069 | PDF export | Click "PDF" | A print window with the report | PASS | `window.open` called and 7.6 KB of HTML written (intercepted, not printed) |

### WhatsApp Bot: Settings

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| SUP-070 | Page loads | Open `/whatsapp-bot` | Title, description with the bot number, ACTIVE pill, five tabs | PASS | Banners state that the server cannot receive, send or use AI locally |
| SUP-071 | Dirty state and Discard | Change Bot name > Discard | "You have unsaved changes." then the old value and "All changes saved." | PASS | |
| SUP-072 | Validation: bot name | Clear Bot name > Save | "Give the bot a name of up to 60 characters." | PASS | Server 422 shown on the field |
| SUP-073 | Validation: timeout | Human mode timeout 0 > Save | "Between 1 minute and 24 hours." | PASS | |
| SUP-074 | Save | Bot name "Crispr Learning QA", timeout 31 > double-click Save Settings | One PUT 200, toast "Settings Saved", values survive a reload | PASS | |
| SUP-075 | Restore | Put back "Crispr Learning" / 30 > Save | Config identical to the snapshot | PASS | JSON diff: identical |
| SUP-076 | Copy callback URL | Click Copy | URL on the clipboard | NOT RUN (clipboard cannot be read from the hidden pane) | |

### WhatsApp Bot: Menu & Rules

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| SUP-077 | List | Open the tab | Tree table with numbers, reply, next action, status; header button "Add Option" | PASS | 37 options |
| SUP-078 | Collapse / Expand all | Click both | Sub-menu rows hide and return | PASS | 39 to 25 to 39 rows (with the two QA rows) |
| SUP-079 | View Tree | Click View Tree, then Esc | Flow tree modal; Esc closes | PASS | Uses the sample name "Asha" for `{name}` |
| SUP-080 | Add: required fields | Add Option > Add Option with nothing filled | "Write what the menu shows, up to 72 characters." and "Write the reply." | PASS | |
| SUP-081 | Add a menu item | "QA Demo Option", keyword "qaword" (Enter), reply "QA reply v1" > Add Option | Toast "Option Added", row numbered 6 | PASS | |
| SUP-082 | Edit a menu item | Row menu > Edit > reply "QA reply v2 edited" > Save Option | Row shows the new reply | PASS | Prefill correct |
| SUP-083 | Rule needs a keyword | Add Option > Appears in "No menu (keyword shortcut)" > no keyword > save | "An option that is not in a menu needs at least one keyword, or nothing can pick it." | PASS | |
| SUP-084 | Add a rule | "QA Rule Shortcut", keyword "qarule", match "anywhere", next action End | Row with number "—" | PASS | |
| SUP-085 | Edit a rule | Row menu > Edit > reply "QA rule reply v2 edited" > save | Row updated | PASS | |
| SUP-086 | Reorder | QA Demo Option > Move Up, then Move Down | Numbers swap with "Connect with a Mentor" and swap back | PASS | 5/6 then 6/5 |
| SUP-087 | Deactivate / Activate | Row menu > Deactivate, then Activate | INACTIVE with number "—", then ACTIVE number 6 | PASS | |
| SUP-088 | Reply type Link needs a resource | Edit > Reply "Link" > save without a resource | "Choose the resource to send." | PASS | |
| SUP-089 | Attach a resource | Choose "QA Resource Link" > save | Row shows "Link QA Resource Link" | PASS | |
| SUP-090 | Delete: cancel | Row menu > Delete > Cancel | Row stays | PASS | |
| SUP-091 | Delete: confirm | Delete "QA Demo Option" and "QA Rule Shortcut" | Rows go; 37 options left | PASS | Options identical to the snapshot afterwards |

### WhatsApp Bot: Admin Numbers

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| SUP-092 | List | Open the tab | Name, number, role, status; "Add Number" | PASS | 7 numbers (5 real, 2 demo) |
| SUP-093 | Validation: empty | Add Number > submit | Name and number messages | PASS | |
| SUP-094 | Validation: bad number | "12345" | "Enter the WhatsApp number with its country code..." | PASS | |
| SUP-095 | Validation: duplicate | 919000000691 | "That number is already saved for Demo Admin Arun." | PASS | |
| SUP-096 | Add | "QA Admin Tester", 919000000699 | Row "+91 90000 00699 Admin ACTIVE" | PASS | DB `whatsapp_bot_admin_numbers` id 13 |
| SUP-097 | Edit role | Edit > Staff > save | Row shows Staff | PASS | |
| SUP-098 | Admin flow for an active number | `whatsapp-bot:simulate 919000000699 "HELP"` | Admin command list, pool admin | PASS | HELP lists BROADCAST for a Staff number: SUP-D20 |
| SUP-099 | Broadcast guard | `... "BROADCAST: qa test"` | Refused while broadcasts are off | PASS | "Broadcasts are switched off..." |
| SUP-100 | Disable | Row menu > Deactivate, then simulate "HELP" again | Row INACTIVE; message handled as public (welcome + menu) | PASS | Also creates lead 67 "QA Admin Tester" |
| SUP-101 | Remove | Row menu > Remove > confirm | Row gone | PASS | Admin numbers identical to the snapshot afterwards |

### WhatsApp Bot: Resources

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| SUP-102 | List | Open the tab | Title, address, type, used by, status | PASS | 23 resources. A resource is an address; there is no file upload here |
| SUP-103 | Validation: empty | Add > submit | Title and address messages | PASS | |
| SUP-104 | Validation: http and junk | `http://insecure.example/x`, "not a url" | "Enter a full https:// address of up to 500 characters." | PASS | |
| SUP-105 | Add a link resource | "QA Resource Link", `https://crisprlearning.com/courses?qa=1` | Row "Link, No option, ACTIVE" | PASS | |
| SUP-106 | Used-by count | After SUP-089 | "1 option" | PASS | |
| SUP-107 | Delete while in use | Row menu > Delete | Disabled with the reason | PASS | "A menu option sends this resource. Change that option first." |
| SUP-108 | Delete | After the option is deleted: Delete > confirm | Row gone | PASS | |

### WhatsApp Bot: Logs and simulated conversation

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| SUP-109 | Log loads | Open the tab | Time, who, pool, type, message, status; 25 per page | PASS | Failed sends read "NOT DELIVERED: WhatsApp sending is not set up on the server" |
| SUP-110 | Pool filter | Public, Admin | 54 + 10 = 64 | PASS | |
| SUP-111 | Message type filter | From the public / From admins / Bot reply / Human reply | 24 + 5 + 30 + 5 = 64 | PASS | |
| SUP-112 | Mobile search | "919000000611", "90000 00611", "00611" | 23 rows each | PASS | |
| SUP-113 | Mobile search: letters | "abc" | Empty state or a hint | FAIL | SUP-D21 (shows all 64 rows) |
| SUP-114 | Date range | From 28 Nov; then To 27 Nov | 24 rows; then "The start date is after the end date." | PASS | The stale rows stay on screen under the error |
| SUP-115 | Page size and pages | Show 50; Next | 50 rows; "Showing 26 to 50" on page 2 at size 25 | PASS | |
| SUP-116 | Number pick | `simulate 919000000611 "6"` | QA option reply + resource link, then the menu again | PASS | "QA reply v2 edited / https://crisprlearning.com/courses?qa=1" |
| SUP-117 | Keyword pick (exact) | `... "qaword"` | Same reply | PASS | |
| SUP-118 | Rule (keyword anywhere, End) | `... "tell me qarule please"` | "QA rule reply v2 edited", nothing more | PASS | |
| SUP-119 | Fallback | `... "random gibberish zzz"` | Fallback message + menu | PASS | AI fallback is on but the key is not set locally |
| SUP-120 | Connect with a member | `... "5"`, then a query | "Switched to Human Mode..."; first message opens a ticket and sends the acknowledgement | PASS | TKT-2026-00031, channel WHATSAPP, category "Connect with Member", created by "WhatsApp Bot" |
| SUP-121 | Human mode silence | A further message | No bot reply | PASS | |
| SUP-122 | Silent word | `simulate 919000000612 "stop"` | No reply | PASS | |
| SUP-123 | Lead timeline | Check `leads` and `lead_timeline_events` for 9000000611 | One event per message with the option picked | PASS | Lead 60: "Selected: QA Demo Option / Resource requested: QA Resource Link" etc. |
| SUP-124 | New log rows without reload | Keep Logs open, simulate, wait 25 s; then switch tab and back | Row appears | FAIL | SUP-D02 (no auto-poll). Tab switch or any filter change does reload: 64 to 65 |

### Email Templates

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| SUP-125 | Page loads | Open `/email-templates` | Title, description, "New Template", tabs Templates / Sent Emails | PASS | Demo rows were missing at the start; I ran `EmailTemplateDemoSeeder` |
| SUP-126 | Search and type filter | "qa_lower", "hostel", "verification code"; System / Custom | Matching rows; 10 system + 3 custom = 13 | PASS | Empty state "No templates found" |
| SUP-127 | Create: required fields | New Template > clear HTML > Create | Four field messages (id, name, subject, HTML) | PASS | |
| SUP-128 | Create: id rules | "AB"; an id that exists | "Use 3 to 80 capital letters..."; "Another template already has this id." | PASS | Typing "qa lower" is normalised to `QA_LOWER` |
| SUP-129 | Create | Name "QA Template Regression", subject `QA {{topic}} for {{name}}`, HTML with `{{name}}`, `{{topic}}`, `{{{details}}}` | Row "Custom, ACTIVE", placeholders name / topic / details detected | PASS | Created as `QA_LOWER` (id 18) |
| SUP-130 | Dirty cancel | Type, then Cancel | "Discard Changes" confirmation | PASS | |
| SUP-131 | Edit with variables and preview | Edit > defaults topic "Fees", details `<b>bold</b>` | Preview subject "QA Fees for Student"; preview iframe sandboxed | PASS | `sandbox=""`; the `<script>` I put in the HTML cannot run in the preview |
| SUP-132 | Deactivate | Untick Active > Save Template | Status OFF; "Send Email" leaves the row menu | PASS | Toast still says "is used from the next email": SUP-D22 |
| SUP-133 | System template guard | Edit `ADMIN_SIGN_IN_OTP` | Id read-only, no Delete, explanatory note | PASS | Not saved |
| SUP-134 | Send Email form | Row menu > Send Email on `PAYMENT_SUCCESS_FOR_ONLINE_ORDER` | Warning that a real email is sent, recipient, placeholder values, attachments, live JSON and subject preview | PASS | Preview updated to "Payment received for order QA-123"; closed with Cancel |
| SUP-135 | Send Email | Press "Send Email" | Email sent and logged | BLOCKED (outbound: live email token) | |
| SUP-136 | Delete | Delete Template > Cancel; again > Delete | Stays; then goes | PASS | DB: no `QA_LOWER` row left |
| SUP-137 | Send log loads | Sent Emails tab | 20 per page, "Showing 1 to 20 of 32 emails" | PASS | |
| SUP-138 | Log filters | Status Failed / Sent; template PAYMENT_LINK; template with no rows | 3 / 29; 8; "No emails found" | PASS | |
| SUP-139 | Log search | Recipient, subject, sender | 1, 8, 24 | PASS | "1 of 1 emails": SUP-D22 |
| SUP-140 | Log pagination | Next | "Showing 21 to 32 of 32" | PASS | |
| SUP-141 | Open an entry | Row menu > View Email on a verification mail; Esc | Status, sent at, to, sent by, template, subject, placeholder values with the code as dots, content; Esc closes | PASS | |
| SUP-142 | New log rows without reload | Watch the log 20 s; switch tab and back | Row appears | FAIL | SUP-D02 (no auto-poll). Tab switch refetches |

### Messenger (`/messenger`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| SUP-143 | Page loads | Open `/messenger` | Inbox list + Compose Broadcast | PASS | No page title / description / actions menu on this screen |
| SUP-144 | Type filter | All Messages / Transactional / Broadcast | 19 = 3 + 16, URL `?type=` | PASS | |
| SUP-145 | List timestamps | Read the time on a message from May or June | Date shown for older messages | FAIL | SUP-D08 |
| SUP-146 | Audience: batches | Target Audience "Multi Selected Batches" > pick "Demo IAT 2027 - Morning A" | Chip + "10 students mapped to the selected batch." | PASS | API: 10 active members |
| SUP-147 | Audience count for two batches | Add "Demo IAT 2027 - Evening B" | Number of students who will receive it | FAIL | SUP-D09 (says 16, 14 unique students) |
| SUP-148 | Select All / Clear All | Use both | 24 selected; none | PASS | |
| SUP-149 | Personalization | Body `Hello {{name}}, ... {{batch}} ... {{roll_no}}` | "Map Personalisation, 3 unmapped"; modal lists the three; Save disabled until all are mapped; after mapping the badge clears | PASS | Fields come from `/admin/messenger/personalization-fields` (Full Name, Email, ... Candidate Key); `{{name}}` is not pre-mapped |
| SUP-150 | Schedule for later | Tick it, pick 15 Jan 2027 10:30 | "Will be sent on ..."; button "Schedule Broadcast" | PASS | Picker minimum is wrong: SUP-D10 |
| SUP-151 | Message preview | Look for a preview of the rendered message | Preview with sample values | NOT RUN (no preview exists in the compose form) | |
| SUP-152 | Confirmation before sending | Fill the form | A confirm step naming the audience and channels | FAIL | SUP-D03 (from code and UI state; the button was not pressed) |
| SUP-153 | Send / Schedule | Press Send Broadcast or Schedule Broadcast | Campaign created | BLOCKED (outbound) | |
| SUP-154 | Validation toasts | Empty subject, body, no channel, no batch, past schedule, unmapped placeholders | Error toast, nothing sent | NOT RUN (the only trigger is the live Send button; read in `MessengerPage.jsx:558-590`) | |
| SUP-155 | Message detail | Open "Join now" | Body, recipients, channel, sent / failed / rate | PASS | 1,469 recipients, 0 sent, 1,468 failed |
| SUP-156 | Download Recipient List | More actions > Download Recipient List | CSV | PASS | `Recipients_<uuid>.csv`, 180 KB (intercepted) |
| SUP-157 | Retry Failed Recipients | More actions > Retry | Confirm modal, re-queue | BLOCKED (outbound: 1,468 real recipients) | |
| SUP-158 | Cancel a scheduled campaign | Open a scheduled one > Cancel | Cancelled | NOT RUN (the two scheduled rows are not demo or QA records) | |

### Social Posts (`/social-posts`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| SUP-159 | Page loads | Open the page | Title, description, "New Post", search, audience filter, post cards | PASS | 7 posts |
| SUP-160 | Validation | New Post > Publish with nothing; URL `javascript:alert(1)`; "One prep journey" without journey / year; a .txt as image | "Enter a title."; "Enter a full link starting with https://"; "Choose a prep journey." / "Choose a year."; "Use a JPEG, PNG, WebP or GIF image." | PASS | |
| SUP-161 | Create with image | Title "QA Social Post 1128", content, https link, IAT 2028, 1x1 PNG > double-click Publish Post | One upload + one POST 201, toast "Post published", card on top | PASS | DB `social_posts` id 8, `type 1`, journey 1 / 2028, image on the Bunny test zone |
| SUP-162 | Draft / schedule | Look for Save as draft or a schedule option | n/a | NOT RUN (the screen has neither: a post goes live on save) | |
| SUP-163 | Edit | Post actions > Edit > title "... edited" > Save Changes | Card shows the new title and "Edited" | PASS | Prefill correct; "Also post to" is not offered on edit |
| SUP-164 | Audience filter and search | Everyone / Any Prep Journey / IAT 2028 / NEST 2026; search title and content | 6 / 2 / 1 / 0 with empty state; 1 and 1 | PASS | |
| SUP-165 | Instagram / Facebook | New Post > "Also post to" | Not selectable when not connected | PASS | Both disabled, "Not connected"; `channels` API `available:false` |
| SUP-166 | Manual and placeholder channels | Second post with YouTube Community + Web Updates ticked | Card shows "To post manually" with Copy text / Open YouTube Studio / Mark as posted, and "Web Updates: Not live yet" | PASS | Shares stored as `manual` and `recorded`; no job queued |
| SUP-167 | Mark as posted | Click it | "Posted" | PASS | DB share status `published`. No confirmation and no undo |
| SUP-168 | Delete | Post actions > Delete > Cancel; again > Delete (both QA posts) | Stay; then go | PASS | 7 posts left |
| SUP-169 | Publish to Instagram / Facebook | Tick a connected channel and publish | Post appears on the channel | BLOCKED (channel not configured; would be a public post) | |
| SUP-170 | Pagination | More than 10 posts | Next page | NOT RUN (only 8 posts) | |

### Web Content Manager (`/web-content-manager`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| SUP-171 | Page loads | Open the page | Page header; sections | FAIL | SUP-D16: no title or description, and the screen holds "New User Auto-Enrollment" and "Discount Codes", no web content |
| SUP-172 | Saved validity is shown | Compare the rows with `get-auto-enrollment-mapping` | Each row shows its date or number of days | FAIL | SUP-D04 (all seven inputs are blank) |
| SUP-173 | Course picker | Select Courses > search "demo" > tick "Demo IISER Course 2027" | Row added with "Valid for (days)" | PASS | The picker also lists books, merchandise and test series (SUP-D16) |
| SUP-174 | Save a new mapping without touching the others | Enter 30 days on the new row > Save Changes | Saved | FAIL | SUP-D04: "Validation Error: Set the validity for Dream IISER - IAT 2025 Crash Course." |
| SUP-175 | Save after retyping | Retype 365 on both duration rows > Save | "Saved", new row persisted | PASS | DB id 40 `COUNTER / 30`; but ids 36 and 32 changed from "365 D" to "365" (SUP-D04) |
| SUP-176 | Remove a mapping | Untick the course > Confirm Selection > Save Changes | Row gone | PASS | DB id 40 `status 0` |
| SUP-177 | Restore | Put "365 D" back on ids 36 and 32 | Same as the snapshot | PASS | Done through the API (the UI cannot write that format); compare ignoring audit columns: identical |
| SUP-178 | Voucher list | Read the table | Code, type, value, valid until, limit, status, actions; footer count | PASS | 15 rows |
| SUP-179 | Voucher: native validation | Value 150 (%), 10.5, empty | Browser blocks: max 100, whole numbers, required | PASS | |
| SUP-180 | Voucher: limited without users | Tick "Limit to Specific User(s)" > Create | "Select at least one user for a limited code." | PASS | |
| SUP-181 | Voucher: user search | Type "Demo Student" > pick one | Results, chip added | PASS | |
| SUP-182 | Voucher: past expiry | Valid Until 1 Jan 2020 > Create Code | Rejected, or shown as expired | FAIL | SUP-D11 (created and shown ACTIVE) |
| SUP-183 | Voucher: create | "QAVOUCHER1128", 10%, min 0, max 100, one demo user > double-click Create Code | One POST, toast "Created", row on top | PASS | |
| SUP-184 | Voucher: duplicate | Create "qavoucher1128" again | Error shown | PASS | "Voucher code already exists: QAVOUCHER1128" |
| SUP-185 | View Users | Row menu > View Users | The user list of the code | PASS | "Signage Demo Student 01" |
| SUP-186 | Status filter | All Codes / Active Only | 16 / 12 | PASS | No "revoked only" option, no search |
| SUP-187 | Revoke | Revoke Code > Cancel; again > Revoke Code | Stays ACTIVE; then REVOKED and the action leaves the menu | PASS | |

Counts by result: PASS 153, FAIL 21, BLOCKED 5, NOT RUN 8 (187 rows).

## Workflows

### 1. Support: thread to ticket to resolution

1. Opened `/support`, searched "Demo Rahul", opened thread 919000000612. Result: 13 messages, header actions shown.
2. Reply > inserted the "Greeting" template, replaced it with "QA reply 1: we will share the resources shortly." > Send
   Message. Result: 201, bubble shown at 22:10. The response body had `"delivery":"failed"` (WhatsApp is not configured)
   and the UI showed nothing about it (SUP-D01). The bot log does record it as NOT DELIVERED.
3. Track as Ticket: empty title rejected, then created "QA Ticket: resources not received" as Draft, Unassigned. Result:
   TKT-2026-00030, audit line in the thread, "Open Tickets" count 13 to 14.
4. View Active Ticket > added "QA internal note 1". Result: listed, counter 1.
5. Assigned to "Demo Support Meera". Result: audit line "Reassigned Unassigned → Demo Support Meera".
6. Tag "Technical Issue"; status Draft to In Progress. Result: both saved (PATCH 200). There is no priority field.
7. Status Resolved. Result: RESOLVED, notes locked. Status In Progress again (reopen). Result: notes unlocked.
8. Reloaded `/support?id=919000000612`. Result: everything persisted; the thread list row reads
   "IN PROGRESS - TECHNICAL ISSUE / Demo Support Meera".
9. Composer > Internal Note Only > "QA composer note 2" (Cmd+Enter). Result: saved as a ticket note. The line it adds to
   the thread disappears on reload (SUP-D13).
10. Composer > Send to Customer + "Send as Resolution and Close Ticket" > "QA resolution reply: issue fixed." Result:
    ticket RESOLVED, `resolvedBy Amith CS`, `noteCount 3`; count back to 13. After a reload the "Resolution" badge is gone
    and the "marked Resolved" line sits above the reply it refers to (SUP-D05, SUP-D06).
11. Block > confirm, Unblock > confirm. Result: Reply hidden while blocked, back afterwards.
12. Open Tickets tab: segments, source, tag, assignee, search and paging all matched the API totals. Opened
    TKT-2026-00030 from "Resolved", reopened it from the drawer, used "Open WhatsApp Conversation" to return to the thread.
13. Reports > November 2026: 13 requests = 4 resolved + 9 pending; type, source and status breakdowns each add to 13;
    13 tickets in the DB for the month; filters and FY 2026–27 (29 = 15 + 14) reconcile; Excel and PDF produced.

### 2. WhatsApp bot: configure, simulate, restore

1. Snapshot of config, options, admin numbers and resources saved to my scratch folder.
2. Settings: bot name "Crispr Learning QA" and timeout 31 saved, reloaded, restored. Result: config identical to snapshot.
3. Menu & Rules: added "QA Demo Option" (main menu, number 6, keyword "qaword"), edited its reply; added rule
   "QA Rule Shortcut" (no menu, keyword "qarule", End), edited its reply. Result: both live at once.
   (During this step I wrongly saved the rule's text into "Courses Offered" and restored it: see the note at the top.)
4. Admin Numbers: added "QA Admin Tester" 919000000699, changed role to Staff. `simulate ... "HELP"` returned the admin
   command list. Deactivated it: the same message then got the public welcome and menu, and created lead 67.
5. Resources: added "QA Resource Link" (https only), attached it to "QA Demo Option". Result: "1 option", Delete disabled.
6. Simulated Demo Anjali (919000000611): "6" and "qaword" returned "QA reply v2 edited" + the link + the menu again;
   "tell me qarule please" returned "QA rule reply v2 edited" and nothing more; gibberish returned the fallback + menu;
   "5" returned "Switched to Human Mode..."; "QA sim: I need help with my fee receipt" returned the ticket
   acknowledgement. Every reply printed `not delivered: not_configured`.
7. Confirmed: Logs tab rows for each message (NOT DELIVERED with the reason); lead 60 timeline has one event per message
   ("Selected: QA Demo Option / Resource requested: QA Resource Link"); ticket TKT-2026-00031 exists (WHATSAPP,
   "Connect with Member", created by "WhatsApp Bot") and shows in Support > Open Tickets after re-entering the tab.
8. Restore: deleted both QA options, the QA resource and the QA admin number. Result: options, admin numbers, resources
   and config all compare identical to the snapshot.

### 3. Email templates

1. `EmailTemplateDemoSeeder` run first (the two custom demo templates and the 32 log rows were absent).
2. New Template: required-field and id validation checked, then created "QA Template Regression" (`QA_LOWER`).
3. Edit: defaults for `topic` and `details`, description, "Hide in log" on one placeholder; live preview subject
   "QA Fees for Student"; unticked Active and saved. Result: status OFF, "Send Email" no longer offered.
4. Opened "Send Email" on the active demo template, filled two placeholder values, saw the JSON and subject preview
   update, cancelled. BLOCKED (outbound) at the Send Email button.
5. Deleted `QA_LOWER` (cancel, then confirm). Result: gone from the list and the DB.
6. Sent Emails: status, template and text filters, paging, and "View Email" on a verification mail (code shown as dots).

### 4. Messenger broadcast (stopped before sending)

1. Target Audience "Multi Selected Batches" > "Demo IAT 2027 - Morning A". Result: "10 students mapped to the selected
   batch." (API: 10). With "Evening B" added: "16" (API: 14 unique students, SUP-D09).
2. Body "Hello {{name}}, QA test for batch {{batch}}. Roll {{roll_no}}." Result: "Map Personalisation, 3 unmapped".
3. Mapped name to Full Name, batch to Place, roll_no to Candidate Key with default "N/A" > Save Mappings. Result: badge
   cleared.
4. Channels: Email and App Push are ticked by default; SMS, WhatsApp, Notify Parents off. Schedule for later shows a
   date-time field and the button becomes "Schedule Broadcast".
5. There is no preview and no confirmation step: the next click on "Send Broadcast" would create and dispatch the
   campaign (SUP-D03). Stopped here; reloaded the page to clear the form. BLOCKED (outbound).

### 5. Social posts and Web Content Manager

1. Social: created "QA Social Post 1128" (IAT 2028, image, link), edited the title, filtered and searched for it, created
   a second post with the YouTube (manual) and Web Updates (placeholder) channels, marked the YouTube share as posted,
   deleted both. No draft or schedule exists on this screen. Instagram / Facebook are not connected, nothing was posted
   outside the local database.
2. Web Content Manager: the screen has no content blocks. I used the auto-enrollment mapping as the editable block:
   added "Demo IISER Course 2027" for 30 days. Saving was refused until I retyped the validity of two existing rows
   (SUP-D04). Saved, removed my mapping, saved again, then restored the two rows' original stored value ("365 D")
   through the API. Discount codes: created "QAVOUCHER1128" for one demo user, checked duplicate handling and View Users,
   revoked it.

## Defects

### Status on 2 December 2026

| Defect | Outcome |
|---|---|
| SUP-D01 | Fixed. A failed reply shows "Not delivered" with Retry, also after reload; Retry resends the same message. Retry was not pressed locally. |
| SUP-D02 | Fixed. Inbox, open conversation, Open Tickets and both logs refresh on their own while visible. A new conversation plays a "whoosh", a new message from the user in the open conversation a mild "ting" (generated in the browser; not listened to). |
| SUP-D03 | Fixed. Send Broadcast opens a confirmation with audience, exact recipient count, channels, schedule and a personalised preview; only its button sends. The form starts with no audience and no channel. Nothing was sent. |
| SUP-D04 | Fixed. Saved validities show; dates and days are stored in their existing forms. |
| SUP-D05 | Fixed. Oldest first within a second. |
| SUP-D06 | Fixed. |
| SUP-D07 | Already fixed before this pass (Escape closes the top-most dialog). |
| SUP-D08 | Fixed. "Today 09:07" or "9 Jun 2026, 09:07". |
| SUP-D09 | Fixed. Unique students counted; the send path already de-duplicated. |
| SUP-D10 | Fixed. |
| SUP-D11 | Fixed. A past Valid Until is refused; lapsed codes show EXPIRED and leave "Active Only". |
| SUP-D12 | Fixed. Only Confirm applies the picker's changes. |
| SUP-D13 | Fixed. Composer notes come back in the thread as internal lines. |
| SUP-D14 | Fixed. Ordered by last message; every column sorts. |
| SUP-D15 | Fixed. One mapping per course, refused on form and server. The four existing CR0004 rows are flagged on screen for staff to remove; Save is blocked until then. |
| SUP-D16 | Fixed. Page header; the picker offers courses and test series only. |
| SUP-D17 | Kept as is. |
| SUP-D18 | Fixed. |
| SUP-D19 | Fixed. Insertable personalisation chips; supported fields fill in on send without mapping. |
| SUP-D20 | Fixed. |
| SUP-D21 | Fixed. |
| SUP-D22 | Fixed. |

Noted: nothing in the backend reads the auto-enrollment mappings when a student signs up, so they may have no effect yet.

### SUP-D01 (Major) Support reply shows as sent when WhatsApp delivery failed
- Screen: `/support` Inbox, reply composer.
- Steps: open a WhatsApp thread, send a reply while the WhatsApp channel cannot deliver.
- Expected: the agent sees that the message was not delivered (badge on the bubble or an error).
- Actual: the bubble looks like any delivered reply.
- Evidence: `POST /api/admin/support/threads/919000000612/messages` 201 with
  `{"id":"1122",...,"delivery":"failed"}`; bot log row 78 "NOT DELIVERED, WhatsApp sending is not set up on the server".
- Suspected: `src/pages/SupportPage.jsx:631-638` (the `delivery` field of the response is never read).

### SUP-D02 (Major) Support Inbox, Open Tickets, bot log and email log never refresh on their own
- Screens: `/support` (Inbox and Open Tickets), `/whatsapp-bot?tab=logs`, `/email-templates?tab=log`.
- Steps: keep the screen open, let a new inbound message / ticket / log row arrive (I used
  `php artisan whatsapp-bot:simulate`), wait.
- Expected: with the Refresh buttons removed, the list updates (poll, focus refetch or similar).
- Actual: nothing changes. What does refetch:
  - Inbox: only a search, assignee, "Pending Only" or page change, or an action of your own. Switching to another tab and
    back does **not** refetch (verified twice: a 22:18 and a 22:42 message stayed invisible after a tab switch).
    The open conversation's messages are not refreshed either.
  - Open Tickets: leaving the tab and coming back, any filter change, or closing a ticket drawer.
  - Bot log and email log: leaving the tab and coming back, or any filter change.
- Evidence: Inbox top row stayed "Demo Rahul 22:15" for 20 s and after Inbox > Open Tickets > Inbox, then became
  "Demo Anjali 22:18" only after toggling "Show Pending Only". No `setInterval` / visibility handler in
  `SupportPage.jsx`, `SupportTicketsTab.jsx`, `WhatsAppBotPage.jsx`, `EmailTemplatesPage.jsx`.
- Suspected: `src/pages/SupportPage.jsx:411` (effect deps), and the Inbox staying mounted while other tabs are shown.
- Severity note: Major for the Inbox (an agent waiting on a customer sees nothing arrive); Minor for the two logs.

### SUP-D03 (Major) Messenger sends a broadcast on one click, with "All Registered Students", Email and App Push preselected
- Screen: `/messenger`, Compose Broadcast.
- Steps: type a subject and a body, click "Send Broadcast".
- Expected: a confirmation that names the audience size and channels before anything is sent.
- Actual (from code and the form's default state; the button was not pressed): `handleSendMessage` goes from validation
  straight to `createCampaign`. The default audience is "All Registered Students" (`audience_filter: {}`) and the Email
  and App Push boxes start ticked. Earlier campaigns in this database went to 1,469 to 5,876 recipients.
- Evidence: `src/pages/MessengerPage.jsx:402` (default audience), `:558-637` (no confirm), default checkbox state read
  from the page (`Email Broadcast=true, App Push Notification=true`). No preview of the rendered message exists either.

### SUP-D04 (Major) Auto-enrollment mappings: saved validity is blank, Save is refused, and a save rewrites the stored format
- Screen: `/web-content-manager`, "New User Auto-Enrollment".
- Steps: open the screen; add any course with a validity; click Save Changes.
- Expected: each saved mapping shows its date or number of days; adding one mapping saves.
- Actual: all seven saved rows show an empty validity input. Save answers "Validation Error: Set the validity for
  Dream IISER - IAT 2025 Crash Course." until every "Valid for (days)" row is retyped. After retyping, the row is stored
  as `365` where it was `365 D`; a date picked in the UI would be stored as `yyyy-mm-dd` where existing rows are
  `dd-mm-yyyy`.
- Evidence: API `validityDuration: "31-12-2026"` and `"365 D"`; DOM values `date=""`, `number=""`; DB after my save:
  ids 36 and 32 `validityDuration "365"` (restored by me to "365 D").
- Suspected: `src/pages/WebContentManagerPage.jsx:127-134` (`toMapping` passes the API value straight into
  `<input type="date|number">`) and `:264-276` (validation and payload). The backend stores `value` as sent
  (`AutoEnrollmentMappingService.php:73`).

### SUP-D05 (Minor) Messages that share a second are shown in reverse order
- Screen: `/support` conversation.
- Steps: open thread 919000000612.
- Expected: "hello" above the bot's welcome; the resolution reply above "Ticket ... marked Resolved".
- Actual: within one second the newest is first, so a bot reply sits above the message it answers.
- Evidence: API returns newest first with second-level timestamps (ids 1090-1095 all `21:49:18Z`); page shows 1095,
  1094, ... 1090.
- Suspected: `src/pages/SupportPage.jsx:550` sorts by `timestamp` only; needs the id as a tie-break.

### SUP-D06 (Minor) "Resolution" badge is lost after a reload
- Steps: send a reply with "Send as Resolution and Close Ticket", reload the thread.
- Expected / actual: badge stays / the message looks like a normal reply.
- Evidence: listed message 1128 has `intent: "SUPPORT_RESOLUTION"` and no `kind`.
- Suspected: `src/pages/SupportPage.jsx:1235-1237` tests `msg.kind === 'resolution'`.

### SUP-D07 (Minor) Escape does not close Support modals and drawers
- Steps: open the ticket drawer on Open Tickets (or "Track as Support Ticket"), press Esc.
- Actual: stays open; backdrop click and X work. WhatsApp Bot and Email Templates drawers do close on Esc.
- Suspected: no key handler in `src/components/support/SupportTicketsTab.jsx` / `src/pages/SupportPage.jsx`.

### SUP-D08 (Minor) Messenger list shows only the time of day
- Steps: open `/messenger`, read the timestamp of "Attendance Alert — 9 June 2026".
- Actual: "09:07" for a June message, "15:06" for a May one; today's and old messages look the same.
- Suspected: `src/pages/MessengerPage.jsx:754-758` (`formatTime`), used at `:884`.

### SUP-D09 (Minor) Batch audience count counts a student once per batch
- Steps: select "Demo IAT 2027 - Morning A" and "Demo IAT 2027 - Evening B".
- Expected / actual: 14 recipients / "16 students mapped to the selected batches."
- Evidence: `list-candidates-in-batches?batchIds=42,41` returns 16 rows, 14 unique ids; the send path de-duplicates
  (`listBatchMemberIds` uses a Set).
- Suspected: `src/pages/MessengerPage.jsx:470-474`.

### SUP-D10 (Minor) "Dispatch at" minimum is computed in UTC
- Steps: tick "Schedule for later" at 22:35 IST.
- Actual: `min="2026-11-28T17:05"`, so the picker offers times up to 5.5 hours in the past (the send handler does reject
  a past time, per the code).
- Suspected: `src/pages/MessengerPage.jsx:1055` (`toISOString()` for a `datetime-local` input).

### SUP-D11 (Minor) Discount code accepts a past "Valid Until" and expired codes show ACTIVE
- Steps: Add New Code with Valid Until 1 Jan 2020.
- Actual: created; row reads "1 Jan, 2020 ... ACTIVE". Existing "TEST123" (1 Jan 2019) is also ACTIVE.
- Suspected: no `min` on the date input and no expiry check in the status pill, `WebContentManagerPage.jsx` (`toVoucher`,
  `:111-123`).

### SUP-D12 (Minor) Course picker: closing with X keeps the changes
- Steps: Select Courses > tick a course > close the modal with the X.
- Expected / actual: selection discarded / the course is added to the list as if confirmed.
- Note: verified for the X button only; "Cancel" was not tried.

### SUP-D13 (Minor) Composer internal note shows in the thread only until reload
- Steps: Reply > Internal Note Only > save; reload.
- Actual: "Internal note by Amith CS: ..." is a local-only line (the note itself is saved on the ticket).
- Suspected: `src/pages/SupportPage.jsx:586-592`.

### SUP-D14 (Minor) Open Tickets rows are not ordered by the column they show, and nothing is sortable
- Actual: "25 Nov 2026, 09:13 pm" (TKT-2026-00020) sits above "26 Nov 2026, 05:13 pm" (TKT-2026-00026). The API order
  looks like last update, the column is last message.

### SUP-D15 (Minor) Auto-enrollment mapping has duplicate rows for one course
- Actual: "IAT 2026 - Exclusive 1 Year Course (CR0004)" is listed four times (ids 39, 38, 37, 35) and the picker toggles
  all of them together by course code. Existing data, shown without any warning.

### SUP-D16 (Minor) "Web Content Manager" has no page header and no web content
- Actual: the sidebar entry opens a page that starts at "New User Auto-Enrollment" and "Discount Codes"; no title,
  description or actions menu. "Select Courses" also offers books, merchandise and test series.

### SUP-D17 (Cosmetic) Inbox preview labels bot and system lines as "You:"; header says "User is texting via his WhatsApp"
- Example: "You: Hi Demo Rahul! 👋 Welcome to *Crispr Learning*..." for a bot message, "You: Status changed to ...".

### SUP-D18 (Cosmetic) Messenger has no standard page header
- The screen starts at "Inbox / Compose Broadcast"; every other screen in the area has a title and description.

### SUP-D19 (Cosmetic) `{{name}}` is suggested by the composer but has to be mapped by hand
- Placeholder text says "Use {{name}} for personalisation", then the mapping modal starts with `{{name}}` unmapped.

### SUP-D20 (Cosmetic) Bot HELP lists BROADCAST for a Staff number and while broadcasts are off
- Evidence: simulate output for the Staff-role QA number. The settings screen says only Admin can broadcast.

### SUP-D21 (Cosmetic) Bot log search ignores non-numeric text silently
- Typing "abc" shows all rows with no hint that only a mobile number is searched.

### SUP-D22 (Cosmetic) Email Templates wording
- Saving a template that was just switched off toasts "QA_LOWER is used from the next email."
- "Showing 1 to 1 of 1 emails".

Observations that are not filed as defects:

- Ticket audit rows come back from the API with `visibleToUser: true` while the UI labels them "Not visible to customer"
  (inferred to be a display flag only; not checked on a phone).
- A custom template's id stays editable in "Edit Email Template" (not saved, so the effect on flows is unknown).
- Resolving a ticket and "Mark as posted" have no confirmation and no undo.
- Messenger still lists two campaigns as SCHEDULED for May 2026 dates (existing rows, not touched).
- Voucher list has no search and no edit; the filter offers only "All Codes" and "Active Only".

## Demo / mock / placeholder findings

| Finding | Where |
|---|---|
| Quick reply templates (Greeting, Apology for Delay, ...) are a hard-coded array, not editable by staff | `src/pages/SupportPage.jsx:38-45` |
| "Web Updates" share channel: "Placeholder for now. Nothing goes live." Ticking it only records a row with status `recorded` | `src/pages/SocialPostsPage.jsx`, `crispr-api/app/Modules/SocialPost/Enums/SocialChannel.php:18-19` |
| Prep-journey years for a post are a fixed list 2026, 2027, 2028 | `src/lib/socialPostsApi.js:13` |
| Tree preview uses the sample name "Asha" for `{name}` | `src/pages/WhatsAppBotPage.jsx:63` |
| "Web Content Manager" manages auto-enrollment and discount codes, not web content (SUP-D16) | `src/pages/WebContentManagerPage.jsx`, `src/lib/legacyScreens.js:420` |
| Inferred, not verified at runtime: nothing in crispr-api reads `auto_enrollment_mapping` except the config service that lists and saves it, so the "New User Auto-Enrollment" block may have no effect on sign-up in this backend | `crispr-api/app/Modules/Config/Services/AutoEnrollmentMappingService.php` (only file that references the table) |
| `buildAudienceFilter` is exported but the Messenger page builds its own filter | `src/lib/notificationsApi.js:122` |
| Social posts have no draft or schedule; Messenger has no preview; tickets have no priority | feature gaps against the test brief, not bugs |
| No demo fallbacks, invented rows or "coming soon" buttons were seen on these screens; every list came from the API | all six screens |

## Data created

Left in the local database:

- Support: ticket **TKT-2026-00030** on demo thread 919000000612 (IN_PROGRESS, Demo Support Meera, Technical Issue,
  3 notes); ticket **TKT-2026-00031** on demo thread 919000000611 (opened by the bot simulation, IN_PROGRESS);
  note "QA app-ticket internal note" on demo ticket TKT-2026-00024; QA replies and audit lines in threads 919000000611
  and 919000000612; a block + unblock on 919000000612 (currently unblocked).
- WhatsApp bot: about 25 log rows for 919000000611, 919000000612 and 919000000699; a new thread and **lead 67
  "QA Admin Tester" (9000000699)**; new timeline events on demo lead 60. The QA options (ids 44, 45), the QA resource and
  the QA admin number (id 13) are deleted. Config, options, admin numbers and resources compare identical to the
  pre-test snapshot.
- Correction made: option 6 "Courses Offered" `replyText` was overwritten by me and restored to its original value.
- Email: `EmailTemplateDemoSeeder` was run (2 demo templates, 32 log rows). `QA_LOWER` is deleted. No email was sent.
- Messenger: nothing.
- Social posts: ids 8 and 9 (soft-deleted), shares 1 and 2; one 1x1 PNG remains in the Bunny test zone
  (`social-posts/social-posts_6b0b0a282a74a7.33409043.png`, the UI offers no way to delete the file).
- Web Content Manager: `auto_enrollment_mapping` id 40 (Demo IISER Course 2027, `status 0`); ids 32 and 36 hold their
  original "365 D" again and ids 34, 35, 37, 38, 39 were re-saved with unchanged values (audit columns moved on all
  seven); voucher **QAVOUCHER1128** (revoked) limited to "Signage Demo Student 01".
