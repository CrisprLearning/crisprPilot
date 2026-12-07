# Commerce, hostel, library and payouts: demo scenarios

Seeded by `Database\Seeders\Story\StoryCommerceSeeder` (remove with `StoryCommerceResetSeeder`). Run it after the people, catalog and tools story seeders. Order numbers and ids change after a reset, so search by student name. All amounts include GST where the catalog charges it (online orders, manual orders). Fee schedules (installments) carry no tax, as the app stores them.

"Today" means the day the seeder ran. Overdue, due-today and "2 days ago" cases are counted from that day.

## Orders (`/orders`)

- Search `Gautham Krishna`: one fee-schedule order, IAT 2027 Complete Classroom Program, ₹1,18,000.00, ₹80,000.00 paid, ₹38,000.00 due, status **Overdue**. The third installment was due on 6 Oct. The second was paid late, on 20 Aug.
- Search `Rizwan K`: **Overdue**, ₹40,000 paid. His second installment is stored as overdue with the note "Cheque 118204 … returned unpaid" (the bounced cheque). The third is also past due.
- Search `Kiran Babu`: NEST Evening, the second installment of ₹30,000 has been overdue since 13 Sep.
- Search `Sneha Mohandas`: **Partial**. Her second installment was part paid (₹25,000 in cash on 7 Aug). The ₹15,000 remainder is "Installment 4", due 10 days after the seed date.
- Search `Malavika Unni`: the same pattern, with ₹20,000 paid and the ₹20,000 remainder due 20 days after the seed date.
- Search `Pranav Unnikrishnan` (late joiner): a pro-rated schedule of ₹85,000 (₹45,000 paid on 5 Oct). The second installment of ₹40,000 is **due today**.
- Search `Aadhya Menon`: paid in full by bank transfer on 5 Jun, plus an online IAT test series order.
- Search `Joel Varghese`: paid in full by SWIFT from Dubai (see the note).
- Search `Abhinav Nair` or `Irene Sebastian`: three installments, all paid on or before their due dates.
- Search `Fathima Nasrin`: a **manual** order with a 50% scholarship discount (note "Merit-cum-means scholarship (50%)"). The total is ₹69,620.00, paid in two parts (cash, then UPI). Open it and check the Events tab: there is a "created" event and a "payment recorded" event.
- Search `Jiya Rose`: manual NEST order, 50% single-parent scholarship, ₹38,350.00 paid by cheque.
- Search `Vaishnavi Anil` and `Ayisha Beevi`: manual orders for ₹0.00 (full waiver), status **Paid**.
- Search `Mohammed Irfan`: two online orders for NEST Evening (₹76,700.00). The first, from 14 Jun, is **Pending/Placed** (the gateway payment failed). The second, from the next morning, is paid.
- Search `Gowri Shankar` (voucher): online weekend course with voucher **ALUMNI-REF**, ₹3,000 off, total ₹33,208.77. `Riya Thomas` (IAT Complete) and `Ameya Joshi` (NEST) also used ALUMNI-REF. `Karthik Ramesh` used **SIBLING10** (₹5,000 off, capped). Check Web Content Manager → Discount Codes: ALUMNI-REF shows 3 uses.
- Search `Ebin Jose` (access pending): online weekend course, never paid (**Pending**).
- Search `Yadu Krishnan`: a manual test-series order, nothing paid yet ("Will pay at the counter on Monday").
- Filter Source = Online, Item type = Test series: 7 story test-series orders (Aadhya, Harikrishnan, Parvathy, Aarush, Cyril, Adithyan, Rohan).
- Alumni (`Alan Thomas`, `Merin Jose`, …): the 2026 crash course, paid in March or April 2026. These fall in the **2025-26** financial year: their invoices are numbered `…/25-26/…`.
- Open any paid order → Documents: invoices and receipts already have numbers in the register (for example `INV/26-27/000xx` and `RCP/26-27/000xx`). Installment orders show one invoice per installment that has fallen due, plus a receipt for each paid one.

Write actions that are safe to try:
- Gautham's third installment: **Mark as paid** (UPI).
- Sneha's Installment 4: record a part payment.
- Yadu's manual order: record a payment.
- Pranav's installment due today: share a payment link. Locally this only previews; do not send.

## Payments (`/payments`)

- Filter Status = Overdue: Gautham (3rd), Kiran (2nd), Rizwan (2nd, stored overdue, and 3rd).
- Filter Method = Cheque: Nandana (full fee), Mariam (3rd), Afra (full fee), Jiya (manual order).
- Filter Method = Demand Draft: Muhammed Shahin's first installment. Filter Net Banking: Yadu, Parvathy and others.
- Search `UPI 6158`: UPI references on first installments.

## Commerce Reports (`/commerce-reports`)

- Set the range to 1 Apr 2026 to today: collections by mode include cash, UPI, card, net banking, bank transfer, cheque, DD and Razorpay.
- Set the range to March and April 2026: only the alumni crash-course payments, which straddle the change of financial year.

## Refunds (`/refunds`)

- **Awaiting approval**: `Bilal Ahmed`, ₹18,000 against his third installment (balance after withdrawal), raised by Nisha Thomas. Safe to approve with mode Bank Transfer, or to reject.
- **Refunded**: Bilal, ₹20,000 (Bank Transfer, decided by the super admin). His order on `/orders` shows ₹20,000 refunded.
- **Refunded**: `Lekshmi Priya`, the hoodie (₹1,178.82) through Razorpay (`rfnd_STORY030P`). Her order is **Refunded**.
- **Rejected**: `Ivan Philip`, full online-course refund, "Outside the 7-day refund window…".
- **Revoked**: `Diya Mathew`, ₹5,000 "Duplicate charge", raised and revoked by Ammu Prasad.

Edge cases to try:
- Raise a new refund on Bilal's third installment while #pending is open. This should be refused, because only one request can be open.
- Ask for more than ₹18,000. This should be refused, because it is above what is left.

## Delivery Orders (`/delivery-orders`) and Inventory (`/inventory`)

- **Received**:
  - `Nihal Shareef`: Hoodie M and T-shirt M, paid 2 days ago, address in Kozhikode.
  - `Adithyan S`: Hoodie XL with "Only 0 in stock, 1 needed". This is the back-order: try Start Processing → Dispatched. The dispatch should be refused for insufficient stock.
- **Dispatched**: `Aarush Mehta` (Gurugram), Delhivery waybill `1490811234567`, typed in by hand. No Delhivery call was made. Do NOT mark it dispatched again through Delhivery booking.
- **Completed**:
  - `Zainab Hameed`: Biology and Chemistry module set plus lab notebook, DTDC `D52710348`.
  - `Harikrishnan V`: 3 × Physics and Maths module set, Professional Couriers `KCT1180442`.
  - Walk-ins collected at the counter (courier "Other"): `Sreelakshmi T` (Calicut) and `Abhinav Nair` (Kochi).
- **Returned**: `Lekshmi Priya`, Hoodie L, India Post `EK482019376IN`, call-back cost ₹90 with note "Size L too big…".
- Inventory, IAT 2027 Physics and Mathematics Module Set: stock **0**. Its movements are the opening 3, then −3 "Order … despatched".
- Hoodie L stays at 15 (−1 dispatched, +1 returned). Biology and Chemistry set: 58 (60 − Zainab − Aarush). T-shirt L: 3. T-shirt S: 24. Lab notebook: 147.

## Residences (`/residences`)

- **Crispr Boys Hostel, Kochi** (`STY-BH-KOC`): 3 of 18 occupied. Houses are Periyar Block (10) and Bharathapuzha Block (8), and the capacity equals the house total. Warden Mohanan K, curfew 21:00–06:00.
- **Crispr Girls Hostel, Kochi** (`STY-GH-KOC`): 4 of 16 occupied. Houses are Nila Block (10) and Pampa Block (6). Warden Sr. Mary Agnes, curfew 20:00–06:00.
- `Bilal Ahmed`: relieved on 20 Nov 2026, with a refund amount of ₹5,000 and the note "…deposit … to be refunded with the course refund (pending with accounts)".

Edge cases to try:
- Edit the boys' hostel capacity to 17. This should be refused, because the houses hold 18.
- Relieve someone with a future date. This should be refused.

## Hostel Fee (`/hostel-fee`)

- Crispr Boys and Girls hostels: each student has a ₹5,000 deposit and monthly invoices from June to December, due on the 10th. Boys pay ₹9,500 a month, girls ₹10,000. Receipt numbers look like `CBH/26-27/0001` and `CGH/26-27/0001`.
- `Hridya Suresh`: November is unpaid and **overdue**, and December is pending.
- `Sneha Mohandas`: November is part paid (₹4,000 of ₹10,000), so ₹6,000 is overdue. December is pending.
- `Muhammed Shahin`: October was paid late, on 24 Oct.
- `Abhinav Nair` and `Zainab Hameed`: December is already paid. The other students have December pending, not yet due.
- `Bilal Ahmed`: June to November paid, no December invoice.

Write actions that are safe to try:
- Collect Hridya's November rent (Cash).
- Pay the balance of Sneha's November rent. A second part payment is refused: the balance must be paid in full.

## Leave Tracker (`/leave-tracker`)

These leaves match the attendance story's absences exactly (`StoryAttendanceSupport::LEAVES`). The page opens on the **Pending** tab; switch to **All** (or Approved / Rejected / Cancelled) to see the history below.

- `Hridya Suresh`: 6 requests. Five are approved home leaves (Jul, Aug, Sep, Oct, Nov). The one for 9–11 Oct is **rejected**, with the reason "She was home two weeks ago and has the AITS practice test…". All were decided by Lakshmi Narayanan.
- `Muhammed Shahin`: approved, 25 Oct 13:30 to 31 Oct 19:00, for the State School Athletics Meet.
- `Sneha Mohandas`: approved, 26 Nov 13:30 to 30 Nov 19:00, with remarks "Will come back by the Monday evening bus". The return date has passed. The app has no "returned" field, so cross-check that attendance shows her absent since 27 Nov.
- **Pending**:
  - `Zainab Hameed`, next weekend, submitted today.
  - `Abhinav Nair`, Christmas, 23–27 Dec.
  - Both are safe to approve or reject.
- **Cancelled**: `Joel Varghese`, future dates. His uncle was to take him home.

## Library (`/library`)

- Overdue tab: `Mariam D'Souza`, Campbell Biology (`KOC-BIO-02-C1`), issued 32 days ago by Ammu Prasad and extended once ("was …"). It is overdue by about 11 days. Return it at the Kochi library.
- `Fidha Mol` (Calicut): History shows 4 returned loans. `CLT-CHE-03-C1` was returned 2 days late. One loan is out: Campbell Biology `CLT-BIO-01-C1`, due in 3 days.
- `Anurag Ravindran`: `CLT-MAT-01-C3` marked **missed** on 20 Oct, with ₹190 charged to his caution deposit.
- Out now: Aadhya (`KOC-PHY-02-C1`), Adithyan (`KOC-MAT-01-C1`), Karthik (`KOC-PHY-03-C2`, extended), Afra (`CLT-CHE-01-C2`).

Edge cases to try:
- Return Fidha's book at the Kochi library. This should be refused ("must be returned to … Calicut").
- Issue Fidha a 3rd book while she holds 2 at Calicut. The rule is 2 books per student.
- Calicut blocks new issues while a loan is overdue. Kochi does not block.

## Instructor Payouts (`/instructor-payouts`), Payout Requests (`/payout-requests`), Instructor Portfolio (`/instructor-portfolio`)

- `Dr. Deepa Menon`: monthly work entries from June to November (₹1,500/h). June to September is paid by bank transfer, and the balance due is ₹1,17,000. Payout #… for ₹54,000 (October) is **awaiting approval**, initiated by Ammu Prasad.
- `Rahul Krishnan`: the October payout of ₹47,600 is **Paid**, recorded as a bank transfer (`UTR SBIN226313904417`). The ledger shows the matching PAYMENT "Payout request #…".
- `Fathima Beevi`: the November payout of ₹49,400 is **Rejected** ("…not confirmed by the Calicut centre head yet").
- `Vinod Pillai`: his bank account is added but **not verified**, so initiating a payout should be refused.
- `Prof. Anand Subramaniam (Guest)`: two guest lectures (₹4,000/h). The first was paid by cheque, the second (₹16,000) is still due.
- Bank details are masked, for example `••••••7781 · HDFC0001207`.

## Not modelled (by design or by the app)

- Library fine for an overdue book: the app only charges damaged or missed copies, so Mariam has no fine row.
- Library reservation or hold: there is no such feature.
- Hostel "returned late" or "not returned": the app stores no return time. Use the return date together with attendance.
- Hostel deposit refund status: there is only a refund amount and a note on the relieved allotment.
- Late-joiner pro-rating: there is no built-in rule. It is a reduced fee schedule with a note.
- STAFFKID100 (100% voucher) is left unused, because a zero-value checkout cannot go through Razorpay. The two full waivers are manual orders instead.
- Asset assignment to staff: the asset register has no assignee field, so nothing is seeded.
