# QA: Commerce and Fees

Screens covered: `/catalog`, `/inventory`, `/orders`, `/delivery-orders`, `/payments`, `/hostel-fee`,
`/commerce-reports`, `/instructor-payouts`, tested in the built-in browser on 28 Nov 2026 against the real
local backend (`http://127.0.0.1:3004`, database `crispr_learning`) as super admin "Amith CS".
Result counts: **PASS 152, FAIL 19, BLOCKED 2, NOT RUN 5** (178 cases).
All six workflows were walked end to end with real records. Money totals were reconciled against the
database on Orders, Payments, Hostel Fees, Instructor Payouts and three reports, and all matched.
Invoice and receipt PDFs now generate (HTTP 200, stored on the Bunny test zone); the 503 is gone.
Two Major defects: invoice numbers are issued from two separate registers and collide, and every invoice
prints a placeholder company address.

How the tests were driven: page reads and most clicks were scripted in the page (the browser pane was
hidden); real mouse double-clicks and real Escape key presses were used where the input method matters.
Where a result depends on that, the Notes column says so.

## Re-test, 2 December 2026

Verdict: every fix listed in the Defects section holds. All 21 cases that failed or were blocked on 28 Nov were re-run in the
built-in browser (own tab, real Escape key presses and a real click for Copy address), against the local API and database, as
super admin. **Re-run 21: now PASS 18, still FAIL 0, BLOCKED 2, N/A (owner decision) 1, not re-run 0.** The two blocked
cases remain blocked for the same reasons as before: one is outbound and one needs a clipboard. One new cosmetic defect (DEF-17).
Money shows with two decimals everywhere it was checked, and the Payments report reconciles with the database to the paisa.

| Case | 28 Nov | 2 Dec | Notes |
|---|---|---|---|
| COM-012 | FAIL | PASS | Two `.click()` in one tick on "Create Catalog Item" sent one `POST /catalog/add`; one row (catalog id 45, QADBL1202, 10000 / 9000 paise) |
| COM-020 | FAIL | PASS | Inactive card has class `is-inactive`, an "INACTIVE" badge, grey card (`rgb(241,245,249)` against white) and muted title text |
| COM-029 | FAIL | PASS | Edit Catalog Item drawer (QA Item Workbook 1128 edited) closes on a real Escape |
| COM-047 | FAIL | PASS | Added variant "QA XL" (0 stock) to QA Tee 1128, trash icon: dialog "Remove "QA XL"?" advises keeping it, focus on "Keep It"; "Remove Anyway" removed it and toasted "Variant Removed" |
| COM-056 | FAIL | PASS | Add Inventory Item drawer closes on a real Escape |
| COM-065 | FAIL | PASS | Orders search "QANEFT1128B" lists order 8000217 |
| COM-073 | FAIL | PASS | CB001 (4 in stock) qty 5: line says "Only 4 in stock; 5 ordered…", a summary warning above the buttons, and Create asks "More Ordered Than In Stock" (Go Back / Create As Back-Order). Went back; nothing sent |
| COM-074 | FAIL | PASS | CB001 × 1: Final ₹399.50. CR00072: ₹65.00 + SGST ₹0.01 + CGST ₹0.01 + Processing Fee ₹0.00 = Final ₹65.02 (form only, not saved) |
| COM-086 | FAIL | PASS | New order 8000223 (₹90, Pending). Two `.click()` in one tick on "Record Part Payment" ₹40 UPI: one POST, one row (payment id 21, 4000 paise). Also two identical concurrent `curl` POSTs to the API: both 200, one row (id 22) |
| COM-095 | FAIL | PASS | Order drawer of 8000216 closes on a real Escape |
| COM-098 | FAIL | PASS | Search "8000216" gives one row (Online ₹25,000.00 PAID) |
| COM-103 | FAIL | PASS | Payments search "QANEFT1128B" lists only that manual payment (8000217, ₹100.00 Bank Transfer) |
| COM-113 | BLOCKED | BLOCKED (outbound) | Not opened this time: generating and emailing a payment link is outbound, and opening the share dialog was refused by the session's safety check. Not run |
| COM-117 | FAIL | PASS | Installment 3 of order 76: line, stored PDF and viewer PDF all say INV/26-27/00009. Fresh payment: installment 4 (payment 86) ₹2,000 Cash QACASH1202 got INV/26-27/00015 on the line, in `candidate_payments.invoiceNo`, in `candidate_order_documents` id 34, on the stored PDF and on the viewer PDF (receipt RCP/26-27/00020 on both). No duplicate number in `candidate_order_documents` |
| COM-129 | FAIL | PASS | "Hand delivery" is not in the saved courier list (Settings `delivery.couriers`; all couriers but "Other" require tracking). DTDC with no tracking was refused in the form (no request). "Other" + "QA Hand delivery" + no tracking dispatched demo order 8000196 (`deliveryCourier` "QA Hand delivery", code OTHER, tracking null, stock 5 → 4). See DEF-17 for a leftover message |
| COM-138 | BLOCKED | BLOCKED (environment) | Real click on Copy address: toast "Could Not Copy… copy it by hand". The test pane denies clipboard access (`NotAllowedError`); the page uses `navigator.clipboard.writeText` only |
| COM-139 | FAIL | PASS | Dispatch dialog of 8000196 closes on a real Escape |
| COM-144 | FAIL | PASS | Menu reads "A one-off charge for one student"; dialog says "One invoice for one student of a hostel" |
| COM-152 | FAIL | N/A (owner decision) | DEF-05 was left as is by the owner. Still shows only the last payment: Dinesh Kumar (Demo), Sep 2026 (invoice 471, receipts 73 Cash ₹5,000 and 74 UPI ₹5,000) shows only "MODE UPI" |
| COM-162 | FAIL | PASS | Payments report, This FY: Online ₹1,54,884.00 + Fee Schedules ₹3,11,898.00 + Manual Orders ₹49,665.08 = Received ₹5,16,447.08; 29 + 19 + 20 = 68 payments. DB manual sum for the FY: 4966508 paise in 20 rows. Refunded ₹619.00 and Net Received shown |
| COM-178 | FAIL | PASS | Payout Ledger of Manoj Kurian (Demo) closes on a real Escape |

Still open
- DEF-05 (Hostel Fees, part payments): left as is by the owner; COM-152 marked N/A.
- No other defect behind a re-run case is still open.
- **DEF-17 · Cosmetic · Delivery Orders (Dispatch dialog). New.** A tracking-number error stays on screen after the courier is changed to one that does not need a number.
  Steps: Mark Dispatched on an order, choose DTDC, leave tracking empty, click Mark as Dispatched (error "Enter the tracking number: DTDC gives one for every consignment."), then switch the courier to "Other".
  Expected: the error goes away, because the tracking number is now "(optional)". Actual: the DTDC error stays under "Tracking number (optional)" until the dialog is submitted. Submitting works (order 8000196 dispatched without tracking).
  Evidence: dialog text after the switch: "Other / Who is carrying it (optional) / Tracking number (optional) / Enter the tracking number: DTDC gives one for every consignment."

Data created (2 Dec)
- Catalog id 45 "QA Double Submit 1202" (QADBL1202, Course, ₹100 / ₹90, unmapped), disabled again at the end.
- Order 8000223 (Liya George (Demo), QA Double Submit 1202, ₹90.00, note "QA re-test 1202 double submit"): payments id 21 ₹40.00 UPI QAUPI1202A and id 22 ₹0.10 UPI QAUPI1202B (the API takes paise; `curl` sent 10). ₹49.90 still pending; invoice and receipt documents not viewed.
- Fee order 76 (Jithin Paul (Demo)): installment 4 (payment 86, created by the 28 Nov run) paid ₹2,000.00 Cash QACASH1202, invoice INV/26-27/00015 and receipt RCP/26-27/00020 stored on the Bunny test zone (`invoices/2026/fee-86-….pdf`). Order 76 is now fully paid.
- Inventory: variant "QA XL" added to QA Tee 1128 and removed again.
- Delivery: demo order 8000196 moved Processing → Dispatched (courier Other "QA Hand delivery", no tracking); Demo Crispr Hoodie M 5 → 4.
- Side note: the 28 Nov hostel rows (custom invoice ₹350, Dec 2026 invoices 411 to 413 and receipts 32, 33) are no longer in the database; the hostel tables were re-seeded on 30 Nov (`hostel-demo-seeder`, 37 invoices).


### Changes after the re-test (2 December 2026)

| Item | Outcome |
|---|---|
| DEF-17 | Changing the courier clears the tracking-number and weight errors (dispatch dialog and order drawer). |

## Second re-test, 2 December 2026

Verdict: the one item built after the first re-test (DEF-17) now passes in both places it appears. It was walked in the
browser (own tab, real clicks on the courier list and the submit button) on demo order 8000198 (Processing), stopping
before any dispatch. The weight error was not seen because none of the saved couriers books a shipment (every submit
button read "Mark as Dispatched", not "Book and Dispatch"). **Checked 1: PASS 1, still FAIL 0, BLOCKED 0, N/A (owner decision) 0.**

| Item | Before | Now | Notes |
|---|---|---|---|
| DEF-17 (Delivery Orders, Dispatch dialog) | FAIL (new, Cosmetic) | PASS | Order 8000198 > Mark Dispatched > DTDC, tracking empty > Mark as Dispatched: "Enter the tracking number: DTDC gives one for every consignment." Switched the courier to Other: the dialog reads "Courier * / Other / Who is carrying it (optional) / Tracking number (optional)" with no error. Closed with Escape; nothing sent |
| DEF-17 (Orders, order drawer) | not checked | PASS | Orders search "8000198" > row > drawer > Mark Dispatched > DTDC, empty tracking > Mark as Dispatched: same error under "Tracking number *". Switched to Other: form reads "Courier * / Other / Who is carrying it (optional) / Tracking number (optional)", no error. Cancelled; Delivery Orders still shows Processing 2 (8000198 unchanged) |

Still open
- Nothing new. DEF-05 stays N/A (owner decision) as recorded above.

Data created (second re-test)
- None. Order 8000198 was not dispatched (form cancelled in both places).

## Test cases

### Catalog (`/catalog`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| COM-001 | Page loads | Open `/catalog` | Title, description, 4 tiles, card grid, no console errors | PASS | 22 items at start; `GET /catalog/list?page=1&size=100` 200 |
| COM-002 | Summary tiles match the cards | Compare tiles with type and status filter counts | Total = all, Courses & Exams = courses + test series, Books & Materials = books + merchandise, Active = active | PASS | 23 = 12 + 7 + 3 + 1; Active 16, Inactive 7 |
| COM-003 | Header action | Look at header | One action, shown as a plain "Add New Catalog Item" button | PASS | |
| COM-004 | Required fields | Add New, click Create with the form empty | Error naming the missing fields, nothing saved | PASS | Toast "Please fill: Title, Brief Description, Original Price, Selling Price." |
| COM-005 | Selling price above original | Original 100, selling 150, Create | Refused | PASS | "Selling price cannot be greater than original price." |
| COM-006 | Zero prices | Original 0, selling 0, Create | Refused | PASS | "Prices must be greater than zero." |
| COM-007 | Next code per type | Open Add (Course), switch Type to Book, then Merchandise | Code offers CR…, then CB…, then M… | PASS | CR0702, CB001, M001 |
| COM-008 | Discount and pricing preview | Original 500, selling 450 | Discount 10%, preview "Save ₹50" | PASS | |
| COM-009 | Create a book item | Title "QA Item Workbook 1128", brief, 500 / 450, unmapped, Create | Created, card appears, total +1 | PASS | DB `catalog.id=41`, code CB001, prices 50000 / 45000 paise |
| COM-010 | Duplicate code | Create again with code CB001 | Server error shown | PASS | 409 "A catalog item with code 'CB001' already exists" as a toast |
| COM-011 | Double submit (real double-click) | Double-click a save button | One request | NOT RUN (a real double-click was done on Orders, COM-079 and COM-087; on this form only the scripted double click of COM-012 was done) | |
| COM-012 | Double submit (two clicks in the same instant) | Fire two clicks on Create in one script tick | One request | FAIL | Two `POST /catalog/add` were sent (200 then 409). See DEF-07 |
| COM-013 | Search by title, code, description | Type "QA Item", "cb001", "zzzqqq" | Matching cards; empty state for no match | PASS | Empty state "No Catalog Items Found" |
| COM-014 | Type filter | Pick Course, Test Series, Book, Merchandise | Only that type | PASS | 12 / 7 / 3 / 1 |
| COM-015 | Status filter | Pick Active, Inactive, then combine with Book | Only that status; filters combine | PASS | 16 / 7; Inactive + Book = 2 |
| COM-016 | Pagination | Next, Previous | 12 per page, "Showing 13-23 of 23" | PASS | |
| COM-017 | Card kebab menu | Hover a card, open the kebab | View Listing Page (disabled without a page URL), Edit, Disable or Enable | PASS | |
| COM-018 | Edit title, price, status | Edit: title "… edited", selling 399.50, Status Inactive, Update | Saved and visible | PASS | DB sellingPrice 39950. Card shows "₹399.5" (DEF-13) |
| COM-019 | Edit tax | Look for a tax field in the item form | Tax can be set | NOT RUN (no tax field exists on the form) | Taxes exist (`catalog.taxDetails`; CR00072 quotes SGST and CGST) but cannot be seen or edited here. Listed under findings |
| COM-020 | Inactive item is recognisable | Look at the card of an inactive item | A badge or dimmed card | FAIL | Card looks identical to an active one; only the kebab ("Enable") or the status filter tells. DEF-10 |
| COM-021 | Enable from the kebab | Kebab, Enable, confirm "Enable Item" | Confirmation dialog, then active | PASS | Toast "Catalog item enabled." |
| COM-022 | Map to an inventory item | Edit, Inventory Item = "QA Stock Workbook …", Update | Card shows the item and its stock | PASS | DB `fk_id_inventory_item=7`; card "· 3 in stock" |
| COM-023 | Variant must be chosen | New Merchandise item, map to an item with variants, Create without a variant | Refused | PASS | "Choose which size of QA Tee 1128 this item sells." (not saved) |
| COM-024 | Page URL saved | Edit, Page URL `https://example.com/qa-item-1128`, Update | Saved; "View Listing Page" enabled | PASS | DB `coursePage` set |
| COM-025 | Image upload | Edit, pick a 40×40 PNG, Update | Uploaded to storage, card shows it | PASS | `displayImage` = `https://test-crispr-learn.b-cdn.net/catalog/catalog_6b0b05….png` |
| COM-026 | Wrong file type | Pick a `.txt` file | Refused | PASS | "Choose a JPG, PNG or WebP image." |
| COM-027 | Out-of-stock shown on the card | Bring the mapped item to 0 in Inventory | Card says "Out of stock" in red | PASS | class `is-out` |
| COM-028 | Cancel closes the drawer | Open Edit, click Cancel | Closes, nothing saved | PASS | |
| COM-029 | Escape closes the drawer | Open Edit, press Escape (real key) | Closes | FAIL | Stays open. DEF-03 |
| COM-030 | Persists after reload | Reload `/catalog`, search "QA Item" | Edited values shown | PASS | |

### Inventory (`/inventory`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| COM-031 | Page loads and tiles | Open `/inventory` | Tiles match the rows (active items only) | PASS | 4 items, 2 books, 2 merchandise, 29 units (12 + 9 + 2 + 6), 1 out of stock |
| COM-032 | Required name | Add Item, submit empty | "Give the item a name." | PASS | |
| COM-033 | ISBN format | ISBN "not-an-isbn" | Refused | PASS | "Enter a 10 or 13 digit ISBN, with or without hyphens." |
| COM-034 | Duplicate name | Name of an existing book | Server error shown inline | PASS | 409 "An inventory item named '…' already exists." |
| COM-035 | Opening stock must be a whole number ≥ 0 | Enter -3, then 2.5 | Refused | PASS | Message for -3 is "must be a whole number" (wording, DEF-13) |
| COM-036 | Create a book with opening stock | "QA Stock Workbook 1128", ISBN, stock 5, double click Add | One item, tiles update, opening movement logged | PASS | DB `inventory_items.id=7`; one row only |
| COM-037 | Receive stock | Kebab, Adjust Stock, Add 10, note | 15 in stock, toast, log row | PASS | |
| COM-038 | Adjust: empty and zero units | Save with empty, then 0 | Refused | PASS | "Enter how many units, as a whole number above zero." |
| COM-039 | Take away more than in stock | Take away 99 of 15 | Refused, preview shows the shortfall | PASS | "Only 15 in stock: you cannot take away 99." |
| COM-040 | Take away | Take away 12 with a note | 3 in stock | PASS | |
| COM-041 | Stock log | Kebab, Stock Log | Every change newest first with balance | PASS | −12 → 3, +10 → 15, +5 opening. The log does not show who made the change |
| COM-042 | Edit details | Edit: empty name refused; rename, change description, Save Details | Saved | PASS | Drawer stays open after saving (variants live in it) |
| COM-043 | Merchandise with variants: validation | Tick variants, submit with none; then two variants named "S" | Both refused | PASS | "Add at least one variant…", "Two variants of an item cannot have the same name." |
| COM-044 | Create merchandise with variants | "QA Tee 1128", Size: S = 2, M = 0 | Created, "1 variant out", tiles update | PASS | Out Of Stock tile 1 → 2 |
| COM-045 | Add a variant | Edit, New variant L = 3, Add variant | Listed, total 5 | PASS | |
| COM-046 | Remove a variant that holds stock | Look at the trash icon of L | Disabled with a reason | PASS | Title "Bring its stock to zero before removing it" |
| COM-047 | Remove an empty variant | Click trash on M (0 in stock) | Asks to confirm, then removes | FAIL | Removed at once, no confirmation and no toast. DEF-09 |
| COM-048 | Rename a variant | Click "S", type "Small", Enter | Renamed | PASS | |
| COM-049 | Adjust stock of a variant | Adjust Stock on QA Tee, +4 | Variant picker shown, count rises | PASS | Defaults to the first variant (Small 2 → 6) |
| COM-050 | Deactivate and activate | Kebab Deactivate, later Activate | Status flips, stock kept, tiles count active only | PASS | No confirmation (reversible) |
| COM-051 | Type and status filters | Book / Merchandise; Active / Inactive | Rows filtered server-side | PASS | 3 / 3; 5 / 1 |
| COM-052 | Search | ISBN without hyphens, variant name, item name, nonsense | Matches name, ISBN, variant; empty state | PASS | "9788173711466" finds both books with that ISBN |
| COM-053 | Out-of-stock behaviour | Take the item to 0 | Row says "Out of stock", tile +1 | PASS | |
| COM-054 | Low-stock warning | Leave an item with 1 unit | A low-stock indication | NOT RUN (the feature does not exist) | Only zero is flagged; there is no reorder level. Listed under findings |
| COM-055 | Per-page control | Open "Show 20" | 20 / 50 / 100 | PASS | |
| COM-056 | Escape closes the Add drawer | Open Add Item, press Escape | Closes | FAIL | Stays open. DEF-03 |

### Orders (`/orders`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| COM-057 | Page loads, tiles | Open `/orders` | Tiles match `/orders/summary` | PASS | 143 orders, 92 paid, 51 not fully paid (6 overdue), ₹31,91,931 collected |
| COM-058 | Source filter | Online / Manual / Fee schedule | Counts add up to the total | PASS | 123 + 5 + 16 = 144 |
| COM-059 | Order status filter | Placed / Confirmed / Cancelled / Refunded | Counts add up | PASS | 44 + 99 + 1 + 0 |
| COM-060 | Payment status filter | Paid / Partially paid / Overdue / Awaiting payment | Counts add up and match the tiles | PASS | 93 + 3 + 6 + 42 |
| COM-061 | Payment mode, item type, item, batch, delivery filters | Pick one value in each | List narrows | PASS | Cash 6, Bank Transfer 4, Razorpay 84; Books & Materials 14; item CB001 1; Batch A 33; Received 2 |
| COM-062 | Created By filter | Open the filter after creating an order | Lists everyone who created a manual order | PASS | "Amith CS" appears only after the page is reloaded (options load once) |
| COM-063 | Date range | From = To = today; then From after To | Today's orders; a clear message for an inverted range | PASS | Inverted range silently shows "No Orders Found" (cosmetic, DEF-13) |
| COM-064 | Search by order id, name, email, phone | Search each | Matches | PASS | |
| COM-065 | Search by payment reference | Search "QANEFT1128B" (reference of a manual payment) | The order is found | FAIL | No rows. DEF-04 |
| COM-066 | Sorting | Click Amount, then Date headers | Sorted both ways | PASS | |
| COM-067 | Pagination and page size | Next, page 5, Show 10/20/50/100 | Pages move | PASS | |
| COM-068 | Row actions per source | Open the kebab on manual, online, fee rows | View Order & Payments, View In Payments, View Invoice; Open In Delivery Orders when it has a delivery | PASS | |
| COM-069 | Manual order: required fields | Add Manual Order, Create with nothing | Errors for customer, item, mode | PASS | Also shows "The amount is still being worked out. Try again in a moment." with no item (wording, DEF-13) |
| COM-070 | Customer search | Type "Liya" | Student result with phone, email, city | PASS | |
| COM-071 | New customer validation | "Create a new customer", submit empty; mobile 12345, bad email | Name, 10-digit mobile, email errors | PASS | Not saved |
| COM-072 | Item picker shows only sellable items | Open the picker | Active items with price; products show stock | PASS | Demo items absent (inactive). Junk real items "m" (₹0.99) and "m2" (₹1.00) are offered: see findings |
| COM-073 | Quantity above stock | CB001 has 1 in stock, set quantity 2 | A warning that stock is short | FAIL | No warning in the drawer (the line still says "1 in stock"); the shortage is only caught at dispatch (COM-126). DEF-16 |
| COM-074 | Totals and round-off | CB001 × 1 (₹399.50); CR00072 (₹65 + SGST 0.01 + CGST 0.01) | Lines add up to the final amount | FAIL | Final ₹400.00 and ₹65.00: rounded to whole rupees with no round-off line. DEF-12 |
| COM-075 | Discount above subtotal | Discount 5000 on 799 | Refused | PASS | "The discount cannot be more than the subtotal (799)." |
| COM-076 | Delivery address pre-filled for products | Add a book | Address block appears from the student's last address | PASS | |
| COM-077 | Partial payment bounds | Partial, amount 9999 | Refused | PASS | "enter an amount above 0 and below ₹700.00" |
| COM-078 | Create a part-paid walk-in order | Liya George (Demo), CB001 × 2, discount 99, Partial 300 Cash | Order created, drawer opens on it | PASS | Order 8000217, total ₹700, paid ₹300; DB `candidate_purchases.totalPayable=70000` |
| COM-079 | Create with a real double-click | Second order, real double-click on Create Order | One order | PASS | One `POST /orders/manual` → 201 (order 8000218) |
| COM-080 | Order drawer contents | Read the drawer | Items, customer, address, totals, payments, actions | PASS | |
| COM-081 | Audit log | Audit Log | Who did what, newest first | PASS | Shows raw field names ("customer candidateId", "notEnrolled:") (DEF-13) |
| COM-082 | Edit order: validation | Edit, empty city, pincode "12" | Refused | PASS | |
| COM-083 | Edit order: save note | Add a note, Save | Saved, shown in the drawer | PASS | |
| COM-084 | Mark as Paid: validation | No mode; 0; 401 of 400 pending; future date | Each refused | PASS | "Only ₹400.00 is pending on this order.", "cannot be in the future" |
| COM-085 | Record a second part payment | 150 UPI with reference | Paid rises, order stays partially paid | PASS | |
| COM-086 | Double submit of a payment (two clicks in the same instant) | Fire two clicks on the submit button in one script tick | One payment | FAIL | Two identical ₹150 payments saved (DB ids 7 and 8). DEF-07 |
| COM-087 | Double submit of a payment (real double-click) | Real double-click on "Record Part Payment" (order 8000218, ₹20) | One payment | PASS | One row (DB id 10) |
| COM-088 | Pay the balance | Mark as Paid defaults to the balance (100), Bank Transfer | Order PAID and CONFIRMED; delivery block appears | PASS | Paid ₹700 in 4 payments |
| COM-089 | Receipt PDF | "View receipt" on a payment | PDF shown in the viewer, Download and Open In New Tab links | PASS | `…/documents/receipt-manual-6/pdf` 200, 24.9 KB, RCP/26-27/00006 |
| COM-090 | Invoice PDF | "View Invoice" | Invoice PDF | PASS | INV/26-27/00007, lines and payment history correct. Company address is a placeholder (DEF-02) |
| COM-091 | Invoice PDFs for online and fee orders | Row kebab, View Invoice on 8000213 (online) and 8000216 (fee) | PDF | PASS | 200 `application/pdf` for online, fee and manual |
| COM-092 | Cancel order | 8000218: Cancel Order with a reason | Marked cancelled, stays listed, payment kept | PASS | |
| COM-093 | Refund: validation | No mode; 21 of 20 paid; 0 | Refused | PASS | |
| COM-094 | Record a refund | Refund 5 Cash with a note | Order REFUNDED, note shown, no money moved | PASS | After a part refund no further refund can be recorded and the order still reads "Outstanding ₹45.00 / pending" (by the documented design; see DEF-15) |
| COM-095 | Escape closes the order drawer | Open an order, press Escape | Closes | FAIL | Stays open. DEF-03 |
| COM-096 | Cross-link to Payments | Kebab, View In Payments | `/payments?order=…` with that order's payments | PASS | 4 rows, Collected ₹700 |
| COM-097 | Cross-link to Delivery Orders | Kebab, Open In Delivery Orders | `/delivery-orders?order=…` | PASS | |
| COM-098 | Duplicate order number in the list | Look at order 8000216 | One row per order | FAIL | Listed twice (Online ₹25,000 and Fee schedule ₹25,00,000). Demo seed data. DEF-08 |

### Payments (`/payments`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| COM-099 | Page loads, tiles reconcile with the database | Open `/payments` | Collected = online paid + manual payments + paid fee rows | PASS | ₹31,92,651 = 2,05,637 + 47,518 + 29,39,496; 125 payments = 83 + 8 + 34 |
| COM-100 | Status filter | Paid / Upcoming / Pending / Overdue / Failed | Counts add up | PASS | 110 / 6 / 1 / 7 / 1 |
| COM-101 | Type, source, method filters | One value each | List narrows | PASS | Full 98 + Installments 27; 83 / 8 / 34; Cheque 3, Cash 7 |
| COM-102 | Search by fee reference and invoice no. | "QACHQ1128", "INV/26-27/00001" | Found | PASS | |
| COM-103 | Search by manual payment reference | "QANEFT1128B" (shown on the row) | Found | FAIL | No rows. DEF-04 |
| COM-104 | Row actions by status | Open kebabs | Paid: view; unpaid: Mark as Paid, Change Due Date | PASS | |
| COM-105 | Installment order drawer | View Order & Payments on order 76 | Each installment with its own actions | PASS | |
| COM-106 | Change amount: validation | 0, -5, same amount | Refused | PASS | "That is the amount it already has." |
| COM-107 | Change amount | 1499 → 1400 with a reason | Installment and order total change | PASS | Order total 4,999 → 4,900 |
| COM-108 | Change due date: validation | Empty, past date | Refused | PASS | |
| COM-109 | Change due date | 30 Jan 2027 → 10 Feb 2027 | Saved | PASS | |
| COM-110 | Merge installments | Merge installment 2 into 3 | 3 becomes the sum, 2 is cancelled, order total unchanged | PASS | 2,900; DB row 77 `status=0` |
| COM-111 | Installment history | History | Every edit with before / after and who | PASS | Shows "Loading…" for about a second first |
| COM-112 | Payment link preview | Share payment link | Recipient, subject and body preview | PASS | |
| COM-113 | Generate link and send email | Click "Generate Link & Send Email" | Link created and emailed | BLOCKED (outbound; Razorpay is not set up locally, the button is disabled) | |
| COM-114 | Mark installment paid: over amount | 3000 of 2900 | Refused | PASS | |
| COM-115 | Part payment of an installment | 900 by Cheque, "Create a new installment" for the rest, rest due date required | 900 paid, new installment 4 for 2,000 | PASS | DB row 86; tiles moved by exactly these amounts |
| COM-116 | Installment invoice is generated and stored | After COM-115, read `invoiceUrl` | PDF on storage | PASS | `https://test-crispr-learn.b-cdn.net/invoices/2026/fee-78-….pdf` 200 |
| COM-117 | Invoice numbers are unique and consistent | Compare the number on the installment line, on the stored PDF and on the PDF the viewer shows | One number per invoice, never reused | FAIL | INV/26-27/00001 is also the invoice of fee order 81; the viewer shows INV/26-27/00009 for the same payment. DEF-01 |
| COM-118 | Sorting | Amount, Paid / Due, Status headers | Sortable | NOT RUN (the three headers are marked sortable but were not clicked) | |
| COM-119 | Escape closes dialogs | Press Escape in the drawer | Closes | NOT RUN (not pressed on this screen; it uses the same drawer component that failed on Orders, COM-095) | Inferred to fail, DEF-03 |

### Delivery Orders (`/delivery-orders`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| COM-120 | Page loads; status tabs | Open the page | Tabs with counts that add up to All | PASS | 0 + 4 + 1 + 4 + 0 + 3 + 2 = 14 at the end |
| COM-121 | No Refresh button | Look at the header | None (removed on purpose) | PASS | |
| COM-122 | Order appears only when paid in full | Watch order 8000217 | Absent while part-paid, in Received once paid | PASS | Drawer said "Not paid yet, so there is nothing to send." |
| COM-123 | Short-stock warning on the card | Card of 8000217 (2 needed, 1 in stock) | Warning | PASS | "Only 1 in stock, 2 needed" |
| COM-124 | Start Processing | Click Start Processing | Moves to Processing, counts update | PASS | |
| COM-125 | Dispatch: required courier and tracking | Mark Dispatched, submit empty | Both required | PASS | |
| COM-126 | Dispatch with short stock | Courier DTDC, tracking, submit | Refused, nothing changes | PASS | 409; "Not enough stock of QA Stock Workbook 1128 v2: 1 in stock, 2 needed." |
| COM-127 | Dispatch after restocking | Add 4 units in Inventory, dispatch | Dispatched; stock 5 → 3 | PASS | Movement `dispatch −2`, order id on it |
| COM-128 | Courier quick picks | Click DTDC, Hand delivery | Fill the courier field | PASS | |
| COM-129 | Hand delivery needs no tracking number | Courier "Hand delivery", empty tracking | Accepted | FAIL | "Enter the tracking number." DEF-11 |
| COM-130 | Edit courier details | Other actions, Edit courier details, change tracking | Saved | PASS | Toast says "Now Dispatched." (wording, DEF-13) |
| COM-131 | Mark Completed | Click Mark Completed | Completed | PASS | No confirmation |
| COM-132 | Call Back: validation | Cost -5, 9999999 | Refused | PASS | "Enter an amount from 0 to 1,00,000." |
| COM-133 | Call Back | Cost 120.5, note | Called Back, cost and note on the card | PASS | Card shows "₹120.5" (DEF-13) |
| COM-134 | Move Back To Inventory | Confirm | Returned, stock back, no further actions | PASS | Movement `return +2`, stock 5 |
| COM-135 | Cancel a dispatched delivery, then return it | Demo order 8000209: process, dispatch, Cancel Delivery, Move Back To Inventory | Cancelled, then Returned; stock restored | PASS | Demo workbook back to 6, hoodie M back to 5 |
| COM-136 | Cancel a delivery in Processing | Demo order 8000199: Keep It, then Cancel Delivery | Keep It does nothing; then Cancelled with no stock step | PASS | |
| COM-137 | Search | Order id, name, pincode; tracking number, item title | Matches | PASS | Id, name and pincode match; tracking number and item title do not (not promised by the placeholder) |
| COM-138 | Copy address | Click Copy address | Copied | BLOCKED (clipboard is unavailable in the hidden test pane; the fallback toast "Could Not Copy… copy it by hand" appeared) | |
| COM-139 | Escape closes the dispatch dialog | Press Escape | Closes | FAIL | Stays open. DEF-03 |

### Hostel Fees (`/hostel-fee`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| COM-140 | Page loads; tiles reconcile with rows and database | Open the page | Invoiced = Collected + Pending + Overdue; footer and balances add up | PASS | ₹3,02,600 = 2,13,000 + 41,600 + 48,000; DB agrees (and again after all writes: 47 invoices, 3,19,150 / 2,21,000 / 50,150 / 48,000) |
| COM-141 | Header menu | Open the round Actions menu | Post Custom Invoice, Generate Monthly Invoices; no Refresh | PASS | |
| COM-142 | Custom invoice: validation | Submit empty; amount 12.5 | Hostel, student, amount, description required; whole rupees | PASS | |
| COM-143 | Post a custom invoice | Demo Annexe Hostel, Gokul Das, ₹350 "QA laundry charge", Nov 2026, due 10 Dec | Invoice raised, cell and tiles update | PASS | Cell "3 · ₹11,200", balance ₹3,350, Invoiced +350 |
| COM-144 | Menu text matches the dialog | Compare menu hint and dialog | Same promise | FAIL | Menu says "for one or more students", dialog takes one student. DEF-14 |
| COM-145 | Issue preview | Generate Monthly Invoices, Demo Girls Hostel, Dec 2026 | Students with rent; those without a fee disabled with a reason | PASS | 2 of 4 selectable; "houses with no monthly fee" note |
| COM-146 | Issue: past due date | Due date in the past | Refused | PASS | |
| COM-147 | Issue monthly invoices with an additional amount | +200 for Bhavana, Issue 2 invoices | 2 rent invoices and 1 additional, new DEC column | PASS | Tiles +16,200, 47 invoices; DB rows 411 to 413 |
| COM-148 | Next month offered after issuing | Reopen the dialog for the same hostel | Moves to the next un-invoiced month | PASS | Jan 2027 |
| COM-149 | Record payment: validation | No mode; 9000 of 8000; 0; future date | Each refused | PASS | |
| COM-150 | Part payment against a cell | Anjali, Dec: 3000 Cash, receipt QA-HF-R1 | Recorded, balance 5,000, tiles move | PASS | Collected +3,000 |
| COM-151 | Pay the balance | Record payment defaults to 5000, UPI, QA-HF-R2 | Cell paid, balance Nil | PASS | Collected ₹2,21,000 |
| COM-152 | Paid invoice shows every payment | Open the paid cell | Both receipts listed | FAIL | Only "UPI / QA-HF-R2" with the first payment's note. DEF-05 |
| COM-153 | Hostel filter | Demo Girls Hostel | Rows and tiles for that hostel | PASS | ₹60,400 / 36,000 / 8,200 / 16,200 add up |
| COM-154 | Status filter and tile click | Overdue, Pending, Fully paid; click the Overdue tile | Students in that state | PASS | 5 / 6 / 6; tile sets the filter |
| COM-155 | Search | Name, student id, nonsense | Rows narrow; empty state with "Clear filters" | PASS | |
| COM-156 | Escape closes the cell panel | Open a cell, press Escape | Closes | PASS | |

### Commerce Reports (`/commerce-reports`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| COM-157 | Orders report for a month reconciles with the database | Orders, This month, Generate | Totals match DB | PASS | Nov 2026: 28 orders, ₹27,44,140 = online 1,39,580 + manual 98,562 + fee 25,05,998; paid ₹26,87,098 |
| COM-158 | Period modes | Date range (1 day), Month, Last month, Last 3 months, This FY, Last FY | Period label and data change | PASS | "1 days" grammar (DEF-13); Month range picker opens but was not generated |
| COM-159 | Inverted or missing dates | From after To; both empty; Generate | Clear message | PASS | "Pick both dates to set the period"; nothing is generated. No message that To is before From |
| COM-160 | Filters | Source Manual; status Paid; item CB001 | Report narrows and matches DB | PASS | Manual 6 orders ₹98,562; Manual + Paid 3 / ₹7,498; CB001 1 / ₹700. The "Order Status" filter lists payment statuses (DEF-13) |
| COM-161 | Payments report reconciles | Payments, This FY | Totals match DB | PASS | 54 payments, ₹30,09,799 = 1,54,884 + 47,518 + 28,07,397 |
| COM-162 | Payments report tiles add up | Compare the source tiles with Received | Sources add up to the total | FAIL | Only Online and Fee Schedules tiles; manual ₹47,518 is missing. DEF-06 |
| COM-163 | Delivery Orders report | Delivery Orders, This FY | Counts match the Delivery screen | PASS | 14 orders, 29 units; by status, item, courier |
| COM-164 | Hostel Payments report | Hostel Payments, This FY | Matches Hostel Fees collected | PASS | 33 payments, ₹2,21,000 |
| COM-165 | CSV and Excel export | Click CSV, Excel | A file is produced | PASS | `orders-report-november-2026.csv` (4.7 KB), `.xlsx` (34 KB); CSV content checked |
| COM-166 | PDF and View HTML | Click PDF, View HTML | A printable report opens in a new window | PASS | New window receives the full report HTML (16.8 KB). The browser print dialog itself was not driven |

### Instructor Payouts (`/instructor-payouts`)

| ID | Test case | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| COM-167 | Page loads; tiles reconcile with the database | Open the page | Balance = earnings − paid; DB agrees | PASS | ₹39,275 = 1,24,875 − 85,600; DB WORK 1,24,875, PAYMENT 85,600 |
| COM-168 | Search, pagination, empty state | Name, subject, nonsense; Next | Rows narrow; "No Instructors Found" | PASS | 32 instructors, 20 per page |
| COM-169 | Row actions and ledger | Kebab: View Ledger, Record Hours, Record Payment | Ledger with running balance | PASS | Empty ledger text for an instructor with none |
| COM-170 | Record hours: validation | Empty; hours -2, rate 0, future date | Refused | PASS | |
| COM-171 | Add hours | Manoj Kurian (Demo): 30 h × ₹800 | Entry added, totals rise | PASS | +₹24,000 |
| COM-172 | Edit hours | 30 → 2.5 h, new description | Amount ₹2,000, totals follow | PASS | |
| COM-173 | Record payment: validation | Empty; above balance; 100.5 | Refused | PASS | 422 "Amount is more than the balance due (₹12,450)." |
| COM-174 | Add payment | ₹4,000 Bank Transfer with reference | Paid out rises; hours settle first in, first out | PASS | 3,600 Settled, 4,950 Partial |
| COM-175 | Edit payment | 4,000 → 12,450 | Balance 0 | PASS | |
| COM-176 | Delete hours that are paid for | Delete the QA hours while fully paid | Refused with a reason | PASS | 409 "₹12,450 has already been paid…; Correct the payments first." |
| COM-177 | Delete payment and hours | Delete the payment, then the hours (each asks to confirm) | Removed; totals back to the start | PASS | ₹10,450 due; page totals ₹39,275 again; rows soft-deleted |
| COM-178 | Escape closes the ledger | Press Escape | Closes | FAIL | Stays open. DEF-03 |

## Workflows

### 1. Catalog and stock

1. Catalog, Add New: Type Book offered code CB001. Created "QA Item Workbook 1128" at ₹500 / ₹450. Result: created (catalog id 41), tiles 22 → 23.
2. Edited it: title "… edited", selling ₹399.50, Status Inactive. Result: saved; the card gives no sign of being inactive (DEF-10). Enabled it again from the kebab with a confirmation.
3. Tax: there is no tax field on the form, so tax could not be edited (finding).
4. Inventory, Add Item: book "QA Stock Workbook 1128", ISBN, opening stock 5. Result: created (item id 7), Units 29 → 34.
5. Received 10 (Adjust Stock, Add): 15. Took away 99: refused. Took away 12: 3. Stock Log showed the three movements with balances.
6. Catalog, Edit the QA item: mapped it to "QA Stock Workbook 1128 v2". Result: card shows "· 3 in stock".
7. Took the item to 0. Result: Inventory row "Out of stock", Out Of Stock tile +1, catalog card "Out of stock" in red. There is no separate low-stock level (finding). Restocked to 1.
8. Created merchandise "QA Tee 1128" with variants; added L, renamed S to Small, removed M (no confirmation, DEF-09), adjusted Small +4, deactivated and reactivated.

### 2. Manual order

1. Orders, Add Manual Order for "Liya George (Demo)": CB001 × 2, discount ₹99, Partial ₹300 Cash. Result: order 8000217, total ₹700, PLACED / PARTIALLY PAID. No warning that 2 were ordered with 1 in stock.
2. Opened the receipt and the invoice. Result: both PDFs render (RCP/26-27/00006, INV/26-27/00007) with correct lines, discount, paid and due amounts. Company address is the placeholder (DEF-02).
3. Edited the order (note). Mark as Paid ₹150 UPI. A scripted double click saved it twice (DEF-07), giving ₹600 paid.
4. Mark as Paid defaulted to the ₹100 balance, Bank Transfer. Result: PAID / CONFIRMED, delivery block "RECEIVED" appeared, 4 receipts listed.
5. Second order 8000218 for "Kavya Suresh (Demo)", course CR00072 ₹65, Pending, created with a real double-click (one order). Recorded ₹20 with a real double-click (one payment).
6. Cancelled 8000218 with a reason, then recorded a ₹5 cash refund. Result: CANCELLED then REFUNDED; the payment stays counted, as documented.
7. Orders list: both orders at the top; "View In Payments" showed the four payments of 8000217 adding to ₹700.
8. Payments: Collected rose by exactly what was recorded (₹31,91,931 + 700 + 20 = ₹31,92,651, equal to the database sum).
9. Commerce Reports, Orders for 28 Nov 2026: 2 orders, ₹765 value, ₹720 paid, both Manual. Matches.
10. Installments (fee order 76, demo): changed an amount, moved a due date, merged two installments, took a part payment that created a new installment, read the history. All saved; the invoice numbering defect (DEF-01) showed here.

### 3. Delivery

1. Order 8000217 appeared in Received only after it was paid in full, with "Only 1 in stock, 2 needed".
2. Start Processing: moved to Processing.
3. Mark Dispatched with DTDC and a tracking number: refused, "Not enough stock … 1 in stock, 2 needed" (409). Nothing changed.
4. Added 4 units in Inventory, dispatched again: Dispatched, stock 5 → 3 (movement "dispatch", order id recorded).
5. Edited the courier details, Mark Completed, Call Back (cost ₹120.50, note), Move Back To Inventory: Returned, stock back to 5 (movement "return").
6. Demo order 8000209: Received → Processing → Dispatched (Hand delivery, which still demanded a tracking number, DEF-11) → Cancel Delivery → Move Back To Inventory. Stock of both demo items restored.
7. Demo order 8000199: cancelled while Processing; no stock step offered, correctly.
8. Every status was visited: Received, Processing, Dispatched, Completed, Called Back, Returned, Cancelled.

### 4. Hostel fees

1. Header menu, Post Custom Invoice: Demo Annexe Hostel, Gokul Das, ₹350. Result: third invoice in his Nov cell, balance ₹3,350, Invoiced +₹350.
2. Header menu, Generate Monthly Invoices: Demo Girls Hostel, Dec 2026, +₹200 for one student. Result: "2 invoices issued … 1 additional charge", DEC column added, Invoiced +₹16,200, Pending +₹16,200.
3. Clicked Anjali's Dec cell: recorded ₹3,000 Cash, then the ₹5,000 balance by UPI. Result: cell paid, Collected +₹8,000, "6 fully paid".
4. Tiles after all of it: ₹3,19,150 invoiced, ₹2,21,000 collected, ₹50,150 pending, ₹48,000 overdue, 47 invoices, 12 students. The database gives exactly the same six numbers.
5. Hostel, status and search filters agree with the rows; the paid cell hides the first receipt (DEF-05).

### 5. Instructor payouts

1. Manoj Kurian (Demo), Record Hours 30 h × ₹800: earnings ₹10,450 → ₹34,450.
2. Edited to 2.5 h: ₹12,450.
3. Recorded a ₹4,000 payment: balance ₹8,450; oldest hours marked Settled, next Partial.
4. Edited the payment to ₹12,450: balance 0. Deleting the QA hours was then refused with a clear reason.
5. Deleted the payment, then the hours (each confirmed): ledger and page totals back to ₹10,450 and ₹39,275.

### 6. Reports

1. Orders, November 2026: reconciled to the database by source and by paid amount (see COM-157).
2. Payments, FY 2026–27: 54 payments, ₹30,09,799, reconciled; tiles do not include manual payments (DEF-06).
3. Delivery Orders, FY: 14 orders by status, equal to the Delivery screen.
4. Hostel Payments, FY: 33 payments, ₹2,21,000, equal to Hostel Fees collected and to the receipts table.
5. Period modes and filters exercised; CSV and Excel produced files; PDF and View HTML wrote the report into a new window.

## Defects

**DEF-01 · Major · Payments / Orders (invoices).** Invoice numbers come from two separate registers that use the same series, so numbers collide and one payment gets two different invoices.
Steps: Payments → an unpaid installment of fee order 76 → Mark as paid (part or full) → read the line ("Invoice INV/26-27/00001") → click "View invoice".
Expected: one invoice number per invoice, never used twice. Actual: the line and the stored PDF say INV/26-27/00001; the PDF the viewer shows for the same installment says INV/26-27/00009 and has a different layout; INV/26-27/00001 is already the invoice of fee order 81.
Evidence: `candidate_payment_invoices` row `{id:1, source:"fee", paymentId:78, invoiceNo:"INV/26-27/00001"}`; `candidate_order_documents` row `{id:1, kind:"invoice", source:"fee", refId:81, number:"INV/26-27/00001"}`; stored PDF `…/invoices/2026/fee-78-….pdf` reads "No. INV/26-27/00001"; `GET /orders/fee/76/documents/invoice-fee-78/pdf` reads "Invoice number INV/26-27/00009".
Suspected: `crispr-api/app/Modules/Commerce/Services/InvoiceService.php` lines 197 to 218 (its own sequence from `candidate_payment_invoices.id`) against the sequence in `OrderDocumentService.php`.
Status (30 Nov): FIXED. One register: only `candidate_order_documents` issues invoice and receipt numbers (unique in the database); the stored PDF of a payment is the same document, under the same number, as the documents viewer and the payment line. Local rows re-numbered: fee payment 78 is INV/26-27/00009 (the viewer's number), fee payment 65 is INV/26-27/00012; both PDFs were stored again.

**DEF-02 · Major · Orders / Payments (invoice and receipt PDFs).** Every invoice and receipt prints a placeholder company address.
Steps: open any invoice or receipt. Actual: under "Crispr Learning" the PDF prints "Company address line 1" and "City, State - PIN". No GSTIN or tax registration appears either.
Evidence: text of `invoice-8000217.pdf`, `invoice-8000209.pdf`, the stored `fee-78` PDF.
Suspected: `crispr-api/config/commerce.php` line 12, default of `COMMERCE_COMPANY_ADDRESS` (not set in the local `.env`). It must be set in production before any invoice is issued.
Status (30 Nov): NOT IN THIS WORK (owner did not list it). The address now comes from Settings › Invoice.

**DEF-03 · Minor · Catalog, Inventory, Orders, Payments, Delivery Orders, Instructor Payouts.** Escape does not close drawers and dialogs.
Steps: open Edit Catalog Item, Add Inventory Item, an order drawer, the Dispatch dialog or a Payout Ledger; press Escape. Expected: closes (as Hostel Fees does). Actual: stays open. Verified with real key presses on Catalog, Inventory, Orders, Delivery Orders and Instructor Payouts; the same key press closes the Hostel Fees panel. Payments was not pressed: it is inferred, because it opens the same order drawer as Orders.
Suspected: no `Escape` handler in `src/pages/CatalogPage.jsx`, `InventoryPage.jsx`, `DeliveryOrdersPage.jsx`, `InstructorPayoutsPage.jsx`, nor in `src/components/OrderActionPanels.jsx` (`Dialog`, line 27) and `ManualOrderDrawer.jsx`.
Status (30 Nov): FIXED (app-wide handler). Checked with real Escape presses on Catalog, Inventory, Orders (order drawer, Audit Log, Refund), Payments (order drawer), Delivery Orders (Dispatch / Courier Details) and Instructor Payouts (Payout Ledger): all close. Mark as Paid uses the same dialog as Refund and was not pressed separately.

**DEF-04 · Minor · Orders, Payments (search).** The reference of a payment on a manual order cannot be searched, though both search boxes promise it and the Payments row shows it.
Steps: record a manual-order payment with reference `QANEFT1128B`; search it in Orders and in Payments. Actual: "No Orders Found" / no rows. A fee installment reference (`QACHQ1128`) is found.
Suspected: `crispr-api/app/Modules/Commerce/Services/CommerceLedger.php` line 714: the term is matched on `p.paymentReference` and `p.paymentTransactionId`, never on `candidate_purchase_payments.reference`.
Status (30 Nov): FIXED. The Orders and Payments search read `candidate_purchase_payments.reference`: Orders finds the order, Payments lists only the payment that carries it.

**DEF-05 · Minor · Hostel Fees.** An invoice paid in parts shows only the last payment.
Steps: pay a ₹8,000 invoice as ₹3,000 Cash (receipt QA-HF-R1) then ₹5,000 UPI (QA-HF-R2); open the cell. Actual: "MODE UPI · RECEIPT NO. QA-HF-R2 · NOTE QA hostel part payment" (the note is the first payment's). The Cash receipt is not shown anywhere on the screen.
Evidence: `payments_hostel_fee_receipts` holds both rows (ids 32, 33); `payments_hostel_fee.id=411` holds `mode=UPI, receiptNo=QA-HF-R2`.
Status (30 Nov): LEFT AS IS (owner).

**DEF-06 · Minor · Commerce Reports (Payments).** The source tiles do not add up to Received.
Steps: Payments report, This FY. Actual: Received ₹30,09,799; tiles Online Checkouts ₹1,54,884 and Fee Schedules ₹28,07,397; the ₹47,518 received on manual orders has no tile and there is no "By source" section.
Suspected: `src/pages/CommerceReportsPage.jsx` lines 211 to 219.
Status (30 Nov): FIXED. Payments report has a Manual Orders tile and a "By source" breakdown; Online + Fee Schedules + Manual Orders = Received (checked against the database: 1,54,884.00 + 3,08,647.50 + 49,624.98 = 5,13,156.48). Refunds of the period are shown beside it as Refunded and Net Received.

**DEF-07 · Minor · Orders (Mark as Paid), Catalog (Create).** The double-submit guard reads React state, so two clicks delivered in the same instant both go through, and the API has no protection of its own.
Steps (scripted): call `.click()` twice in one tick on the submit button of Mark as Paid (₹150, UPI, reference QAUPI1128A). Actual: two identical payments (DB `candidate_purchase_payments` ids 7 and 8). The same on Catalog sent two `POST /catalog/add` (200, then 409 only because the code is unique).
Not reproduced with a real mouse double-click (one request each on Create Order and Record Part Payment), so ordinary users are protected; a duplicate payment needs an automated or extremely fast repeat.
Suspected: `src/components/OrderActionPanels.jsx` lines 68 to 86 (`if (saving) return; setSaving(true)`); a ref-based guard or an idempotency key on `POST /orders/manual/{id}/payments` would close it.
Status (30 Nov): FIXED. Every admin write is idempotent in one middleware (an `Idempotency-Key` is honoured for 24 hours; without one an immediate identical repeat is answered with the first response), and the commerce forms use a ref guard and one key per open form. Two `.click()` calls in one tick on Mark as Paid, Refund, Create Order, Catalog Create and Record Hours each wrote one row.

**DEF-08 · Minor · Orders, Payments, Reports (demo data).** The admission demo seed stores a fee row in paise, and the same order is listed twice.
Actual: order 8000216 appears as Online ₹25,000.00 and again as Fee schedule ₹25,00,000.00 PAID; that row adds ₹25,00,000 to Orders "Collected", Payments "Collected" and every report, and shows as a separate "RAZORPAY" method next to "Razorpay".
Evidence: `candidate_payments.id=85` `{amount:2500000, fk_id_candidate_purchases:8000216, method:"Razorpay", createdBy:"admission-demo-seeder"}`; the ledger reads this table in rupees.
Suspected: `crispr-api/database/seeders/AdmissionDemoSeeder.php`. Seed data only; no application code writes such a row.
Status (30 Nov): FIXED by the money refactor; the duplicate demo row `candidate_payments.id=85` (createdBy admission-demo-seeder) was deleted from the local database, so order 8000216 is listed once.

**DEF-09 · Minor · Inventory.** Removing a variant has no confirmation and no toast.
Steps: Edit an item with variants, click the trash icon of a variant with 0 stock. Actual: removed immediately.
Status (30 Nov): FIXED. Removing a variant asks first, advises keeping it (what is lost, that a zero-stock variant costs nothing), with "Keep It" as the default button; a toast confirms the removal.

**DEF-10 · Minor · Catalog.** An inactive item's card looks exactly like an active one (no badge, no dimming).
Status (30 Nov): FIXED. An inactive card has an "Inactive" badge, a greyed picture and muted (still readable) text on a grey card.

**DEF-11 · Minor · Delivery Orders.** "Hand delivery" still requires a tracking number ("Enter the tracking number."), so staff must invent one. The API rule requires both fields for a dispatch.
Status (30 Nov): FIXED. Courier is a dropdown from Settings (`delivery.couriers`, active ones); the tracking number is required only when the courier requires one; "Other" takes an optional typed name. The API validates the courier against Settings and stores its code beside its name. Hand delivery is not in the locally saved courier list, so the no-tracking path was exercised with "Other".

**DEF-12 · Minor · Orders (manual order totals).** The final amount is rounded to whole rupees with no round-off line, so the lines do not add up: ₹399.50 × 1 → Final ₹400.00; ₹65.00 + SGST ₹0.01 + CGST ₹0.01 → Final ₹65.00.
Status (30 Nov): FIXED by the money refactor. Verified: ₹399.50 × 1 totals ₹399.50 in the form, the order drawer, the invoice PDF and the orders report. Order 8000218 predates the refactor and keeps its stored ₹65.00 with ₹0.03 of tax.

**DEF-13 · Cosmetic · several screens.** Wording and formatting:
- Amounts lose the trailing zero: "₹399.5" on the catalog card, "Call-back cost: ₹120.5" on the delivery card.
- "1 days" in the report period.
- Negative opening stock says "must be a whole number".
- An empty manual-order form shows "The amount is still being worked out. Try again in a moment."
- Editing courier details toasts "Now Dispatched."
- The order Audit Log prints raw field names ("customer candidateId", "notEnrolled:").
- The reports filter labelled "Order Status" lists payment statuses, so cancelled and refunded orders cannot be picked.
- An inverted date range on Orders silently shows an empty list.
Status (30 Nov): FIXED. Trailing zeros (catalog card ₹399.50, call-back cost ₹120.50); "1 day"; a negative opening stock says it cannot be negative; an empty manual-order form says what is still needed; editing courier details toasts "Courier details updated"; the Audit Log prints labels and formatted values; the reports' "Order Status" lists order statuses (a separate "Payment Status" filter keeps the old one); an inverted date range is explained on Orders and Commerce Reports (Payments and Delivery Orders have no date range).

**DEF-14 · Cosmetic · Hostel Fees.** The header menu describes Post Custom Invoice as "A one-off charge for one or more students"; the dialog raises it for one student.
Status (30 Nov): FIXED. The menu note reads "A one-off charge for one student".

**DEF-16 · Minor · Orders (Add Manual Order).** No warning when the quantity ordered is more than the stock: CB001 had 1 in stock, quantity 2 was accepted with the line still reading "1 in stock". The order is taken and paid, and the shortage only surfaces at dispatch.
Status (30 Nov): FIXED. (a) Add Manual Order warns on the line ("Only 5 in stock; 6 ordered") and above the buttons, and asks for confirmation before saving a back-order; the API refuses the order without that confirmation. (b) The student checkout refuses a cart for more than is available, naming the item and the quantity, at cart validation and again at purchase (tests only; the student checkout was not driven in a browser).

**DEF-15 · Minor · Orders (design gap, as documented in COMMERCE_API.md).** After a part refund (₹5 of ₹20 paid) the order becomes REFUNDED and Refund is no longer offered, so the remaining ₹15 cannot be recorded; the cancelled and refunded order still shows "PARTIALLY PAID", "Outstanding ₹45.00" and "₹45.00 pending", and still counts in every total.
Status (30 Nov): FIXED. A part refund makes the order Partially Refunded; further refunds can be recorded up to what was paid, each its own record; it becomes Refunded when everything paid is refunded. A cancelled or refunded order shows no "Partially paid", "Outstanding" or "pending", and tiles and reports count received as paid minus refunded. Walked on order 8000218 (₹5 + ₹5 + ₹10 of ₹20).

## Demo / mock / placeholder findings

- Placeholder company address on all invoices and receipts: `crispr-api/config/commerce.php:12`, `.env.example:244` (DEF-02).
- Report print header is hard-coded "Crispr Pilot · Educational Platform · www.crisprlearning.com": `src/pages/CommerceReportsPage.jsx:135`, `src/lib/reportExport.js:65`.
- Share payment link: "Razorpay (not set up)" locally, so the send button is disabled; the email body preview is real.
- Real (non-demo) catalog rows that look like leftovers and are offered in the Add Manual Order picker: "m" (code `m`, ₹0.99), "m2" (₹1.00), three "IAT Crash Course 2026" at ₹65 (CR00070, CR000701, CR00072). Worth cleaning before production.
- Instructor list contains "Delete Me Instructor (Demo)".
- Admission demo fee row in paise inflates commerce totals by ₹25,00,000 (DEF-08).
- Missing features rather than mocks: no tax field on the catalog form; no low-stock level in Inventory; no way to void a hostel invoice or reverse a hostel payment from the console (the QA ₹350 invoice below cannot be removed); Hostel Fees takes only Cash and UPI; no export on Instructor Payouts; catalog items can be disabled but not deleted.
- No fake data, "coming soon" text, dead buttons or invented fallbacks were seen on the eight screens; every list came from the API.
- Outside this area but visible on every screen: the browser tab title is "VegaPilot React Migration".

## Data created

- Catalog: id 41 "QA Item Workbook 1128 edited" (CB001, Book, active, mapped to inventory item 7, test image on Bunny `catalog/catalog_6b0b052710b5f9.94645977.png`).
- Inventory: item 7 "QA Stock Workbook 1128 v2" (5 in stock, 8 movements); item 8 "QA Tee 1128" (variants Small 6, L 3; M removed).
- Orders: 8000217 (Liya George (Demo), ₹700, paid in 4 payments including one duplicate ₹150, delivery Returned); 8000218 (Kavya Suresh (Demo), ₹65, ₹20 paid, cancelled, ₹5 refund recorded). Invoice INV/26-27/00007 to 00009 and receipts RCP/26-27/00006 and 00007 were numbered by viewing documents.
- Fee order 76 (Jithin Paul (Demo)): installment 3 changed to ₹1,400 then merged with installment 2 (row 77 cancelled), due 10 Feb 2027, ₹900 paid by cheque QACHQ1128 (invoice PDF on Bunny `invoices/2026/fee-78-….pdf`), new installment 4 of ₹2,000 due 1 Mar 2027 (row 86).
- Delivery (demo orders): 8000209 now Returned; 8000199 now Cancelled.
- Hostel fees: custom invoice ₹350 "QA laundry charge" for Gokul Das (Demo), pending; Dec 2026 invoices for Demo Girls Hostel (rows 411 to 413: Anjali ₹8,000 paid with receipts QA-HF-R1 and QA-HF-R2; Bhavana ₹8,000 + ₹200 pending).
- Instructor payouts: nothing left; the QA hours and payment on Manoj Kurian (Demo) were deleted (soft-deleted rows remain).
- Not mine: catalog id 42 "QA Course Catalog Item 1128" (QACRS1128) was created by another session.
