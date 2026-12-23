# Pilot Portal: Operational Workflow Audit

18 December 2026. The step counts are clicks and screens for a Super Admin, traced in the running portal and in the page source.

Nothing in this document changes a business rule. Where a recommendation would change behaviour (for example, where a record opens), it is flagged for the owner's decision.

---

## W1. Find a student and see everything about them

The most frequent lookup: a parent calls, a fee question, an attendance query.

| | Today |
|---|---|
| Start | Any page |
| Steps | 1. Sidebar → Students (open the group, then click) · 2. Type in search (debounced) · 3. Find the row, then the ⋮ row menu → View Profile · 4. **Student Details opens in a new browser tab** · 5. Tabs inside Student Details for enrolments, fees, feedback |
| Alternative | ⌘K Spotlight → type the name → pick the person: 2 steps, the fastest path, but not obvious to new staff |
| Completion | Student Details tab |
| Friction | 1. **Student Details has no id in its URL.** The list stores the student in `localStorage.selectedStudent` and opens `/candidate-detail` in a new tab (`StudentManagementPage.jsx:320`). The page can't be bookmarked or shared, and a reload or a second student opened in another tab shows whichever was stored last. 2. A new tab per lookup: after five lookups the staff member has six tabs. 3. The list shows the internal UUID under each name, not the short code staff say on the phone (`STORY-001`). 4. Student 360 (a separate screen) and Student Details overlap. |
| Recommend | 1. Open Student Details in the same tab at `/candidate-detail?id=<id>`, reading the id from the URL (keep `localStorage` as a fallback). **P1, M, frontend only.** 2. A row click opens the profile; keep ⋮ for actions. 3. Show the short code, with the UUID behind a copy button. 4. Put the Spotlight hint ("Find anyone: ⌘K") as placeholder text in the sidebar search. |
| Gain | 3 steps instead of 5; no tab sprawl; shareable links between staff. |

## W2. Create or update a student record

| | Today |
|---|---|
| Steps | Students are created through admission (W4) or by self-sign-up in the app, not on the Students page. Edit: Student Details → edit inside the profile. |
| Friction | There is no "Add student" on Students, so staff look for it there first. The Students header has no primary action at all. |
| Recommend | Put a header action "Admit a student" on Students that links to Admission Workflow (no new business logic). **P2, S.** |

## W3. Manage a batch: create, add students, give access

| | Today |
|---|---|
| Start | Batches → Batch Management |
| Steps | 1. Header ⋯ menu → Create New Batch (the main action is hidden in a menu) · 2. Fill the form drawer · 3. Save · 4. Find the batch in the list · 5. Row ⋮ → Students → Add Students modal · 6. Search and select · 7. Save · 8. Row ⋮ → link courses and test series · 9. "Tag teacher" pill → pick a class teacher |
| Decisions | Offline or online; capacity; schedule; which courses grant access |
| Friction | 1. The primary action is in the ⋯ FAB, which also happens on about 25 other pages. 2. After creating a batch the user has to find it again in the list. 3. "N waiting for access" is shown on the row, but the action to grant access is a separate trip. |
| Recommend | 1. A visible "Create batch" button (amber) with the ⋯ kept for secondary actions. **P1, S.** 2. After create, open the new batch's detail (`/batch-detail`) with an "Add students" call to action. **P2, S.** 3. Make "14 waiting for access" a link that opens the access step pre-filtered. **P2, M.** |
| Gain | Removes 2 navigation steps and the search for the new batch. |

## W4. Lead to admission to enrolment

| | Today |
|---|---|
| Start | Admissions → Leads |
| Steps | 1. Add New Lead (dialog, 8 fields) · 2. Follow up: status and interest pills inline on the row (good, no navigation) · 3. Convert: Admission Workflow → move the lead through the pools · 4. Enrolment and payment: Enrollments / Orders |
| Friction | 1. Seven summary tiles plus six filters before the list (fixed to one row). 2. Four screens own one funnel: Leads, Admission Workflow, Enrollments, Orders. A counsellor has to know which to open. 3. Mapped course is "Not mapped" on most rows. |
| Recommend | 1. On the lead drawer, show the funnel stage with one "next step" button that deep-links to the right screen with the lead pre-selected. **P2, M.** 2. Save each counsellor's Leads filters (preferences store). **P2, S.** |

## W5. Create an exam and publish it in a test series

| | Today |
|---|---|
| Steps | 1. Assessments → Exams → Create New Exam · 2. Exam Creation Wizard (sections, questions from the Question Bank, marks, timing) · 3. Publish · 4. Assessments → Test Series → create or edit the series → add the exam · 5. Catalog: the series is sold through a catalog item · 6. Batches: give the batch access |
| Friction | 1. Exam, Test Series, Catalog and Batch access are four places for one release. 2. The page title used to say "Exam Listing" under the sidebar entry "Exams" (fixed). 3. QA defect DEF-24 (`docs/qa/README.md`): Edit Quiz loads every question of the quiz's bundles. This is a functional bug, outside UI scope. |
| Recommend | At the end of the wizard, offer "Add to a test series" with a series picker. **P2, M.** In Test Series, show where each series is sold (it is already in the row's metadata; make it a link to Catalog). **P3, S.** |

## W6. Review student performance and act on risk

| | Today |
|---|---|
| Start | Insights → At-Risk Radar (or Home → My Day) |
| Steps | 1. Filter (8 filters) · 2. Open a student row → flag drawer · 3. Assign an owner / record an action |
| Strengths | Every flag has an owner, a reason and a trend. "My Flags" is a personal queue. This is the best operational screen in the portal. |
| Friction | 1. Eight filters on two rows. 2. The table overflows right at 1440px (the Owner column is cut off). 3. At-risk counts are not on Home's Needs Attention. |
| Recommend | 1. Default to "My Flags" for anyone with flags; keep Centre, Batch and Owner as primary filters, and put Signal, Radar, Flag status and Trend under "More filters". **P2, M.** 2. Add an "At-risk: N unassigned" row to Home's Needs Attention. **P2, S.** |

## W7. Take or reconcile a payment; refund

| | Today |
|---|---|
| Steps (manual payment) | 1. Store → Orders → Add Manual Order (drawer) · 2. Pick student, item, batch · 3. Record payment · 4. Invoice from the order's documents |
| Steps (refund) | 1. Finance → Payments → row → Request Refund · 2. A designated approver sees it on Home's My Day ("Waiting for your approval") → approve |
| Strengths | The approvals queue on Home is exactly right. Idempotent writes. Refund status is clear. |
| Friction | 1. Orders has 11 filters on three rows before the first row. 2. The Collected tile value was cut off (fixed). 3. The Orders and Payments lists overlap. Staff ask "where do I see that the fee was paid?" |
| Recommend | 1. On Orders, keep Search, Order status, Payment status and Date inline, with the rest under More filters; remember filters. **P1, M.** 2. Name the distinction in the header subtitles: Orders = what was bought; Payments = money received. **P3, S.** |

## W8. Generate a report

| | Today |
|---|---|
| Paths | Insights → Progress Reports (per batch, PDF), Finance → Commerce Reports (month grid, export), Daily Digest (a 7-table page) |
| Friction | 1. "Reports" in the sidebar was ambiguous; it is now "Commerce Reports". 2. Daily Digest is 7,000px tall. 3. Exports are scattered: Leads has Export; other lists don't. |
| Recommend | A consistent "Export CSV" in the header of every list page that the API supports. Collapsible digest sections. **P2, M.** |

## W9. Day start for an administrator

| | Today |
|---|---|
| Steps | Sign in → Home: greeting, pins, My Day (tasks and approvals), calendar, Needs Attention (leads, support, surveys), then into a module |
| Friction | Needs Attention sits below the fold and loads late; the large clock card takes prime space. |
| Recommend | Two columns above the fold: My Day (left) and Needs Attention with counts for Support, Leads, At-risk, Refund approvals and Leave approvals (right). Compact pins. **P2, M.** |

---

## Summary of efficiency gains

| Workflow | Steps today | Steps after the recommendations | Main lever |
|---|---:|---:|---|
| W1 Find a student | 5 (new tab) | 3 (same tab, shareable URL) | URL-addressable detail, row click |
| W3 Create batch and add students | 9 | 7 | Visible primary action; land on the new batch |
| W5 Exam to test series | 6 screens | 4 | "Add to series" at the end of the wizard |
| W6 Act on at-risk | 3 plus filter setup | 3, pre-filtered to My Flags | Default view and filter grouping |
| W7 Find an order | 11 filters visible | 4 visible | Progressive disclosure, remembered filters |

**Already improved in this pass** (no business logic touched):

- Page titles match the sidebar, so users can confirm where they are.
- The sidebar folds sections you leave.
- The keyboard focus ring is visible again.
- Row-action and search controls are named for screen readers.
- The Orders summary shows the full collected amount at laptop widths.
