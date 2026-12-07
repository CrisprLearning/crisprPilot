# Demo data for manual testing: the 2026-27 academic year

One connected, realistic year at two centres. The same 65 students, their
families and the staff appear on every page, so a student you meet in
Attendance has the matching fees, leaves, results, tickets and orders
everywhere else.

## Load, refresh, remove

Run in `crispr-api` (local or staging only; both refuse production):

```bash
php artisan db:seed --class=StoryDemoSeeder
```

```bash
php artisan db:seed --class=StoryDemoResetSeeder
```

- Running the seeder again changes nothing. To refresh the "right now"
  scenarios (a live class that is live, one starting in an hour, today's
  punches, attempts in progress, the login lockout), reset and seed again just
  before you test.
- Only story rows are removed by the reset. The older per-screen demo sets
  (`PortalDemoSeeder`, `BatchDemoSeeder`, …) are separate and untouched.
- Nothing leaves the machine: no email, WhatsApp, SMS, payment gateway,
  courier, Bunny, YouTube, Meet or getstream call is made. Failed and "sent"
  messages are history rows only.
- **Never press Retry on a failed WhatsApp message or Send on a story email
  while those services are connected:** the story numbers are fake but valid
  looking, and the Gulf parents' numbers are real formats.

How to spot story data: student mobiles `71000000xx`, parents `71000010xx`,
staff `71000020xx`, leads `71000030xx`; emails `@story.crispr.test`; student
keys `STORY-001` … `STORY-066`; product codes `STY…`. Names carry no "(Demo)"
suffix.

## The cast at a glance

| Batch | Centre | Students | Class teacher |
|---|---|---|---|
| IAT 2027 Kochi - Morning A | Crispr Kochi Centre | 22 (21 current) of 24 seats | Lakshmi Narayanan |
| NEST 2027 Kochi - Evening B | Crispr Kochi Centre | 12 of 12 (full) | Joseph Kuriakose |
| IAT 2027 Calicut - Regular | Crispr Calicut Centre | 16 of 20 | Shabna Rahman |
| IAT 2027 Online - Weekend | Online | 10 (+2 dual members) of 40 | Arjun Varma |
| IAT 2026 Kochi - Concluded | Kochi, archived | 6 alumni | Thomas Mathai (now inactive) |

Instructors Dr. Deepa Menon (Biology), Rahul Krishnan (Physics), Fathima
Beevi (Chemistry), Vinod Pillai (Maths) and a guest, Prof. Anand
Subramaniam. Counsellors Nisha Thomas and Hari Shankar; support Ammu Prasad
and Sreekutty Mohan. Hostels: Crispr Boys Hostel and Crispr Girls Hostel,
Kochi.

The full cast, with every student's tags, is in
`crispr-api/database/seeders/Story/StoryCast.php`.

## Follow one student across pages

These are the quickest way to check that the pages agree with each other.
Search each name on the pages listed.

| Student | The story | Check on |
|---|---|---|
| **Aadhya Menon** | Topper, never absent, paid in full. Came in on the Kochi staff-training holiday (7 Nov). | Batch Performance (top of Kochi A), Exam report AITS 03, Attendance calendar (holiday + present), Orders (one payment), Student 360 |
| **Gautham Krishna** | Late on ~40% of days; course fee overdue; his AITS 02 timed out; his mother writes in Malayalam. | Offline Attendance (late), Orders (Overdue), Exam report, Support inbox, a duplicate lead "Hrithik Menon" points at him |
| **Hridya Suresh** | Homesick hostel student: six home leaves (one rejected, she attended), scores falling since October, November hostel rent overdue. | Leave Tracker, Attendance calendar (leave days absent, 9–11 Oct present), Batch Performance (needs attention), Hostel Fee |
| **Sneha Mohandas** | Went home 27 Nov, due back 30 Nov, never returned; part-paid course fee and hostel rent. | Leave Tracker, Attendance (absent since 27 Nov), Orders (partial), Hostel Fee, a long support thread with attachments |
| **Muhammed Shahin** | Approved leave for the state athletics meet, 26–31 Oct; October hostel rent paid late. | Leave Tracker, Attendance calendar, Hostel Fee |
| **Nandana Prasad** | Ill for 9 class days in September; missed the September tests, then recovered. | Attendance calendar (Sept), Exam reports (absent from Physics chapter test), Batch Performance trend |
| **Pranav Unnikrishnan** | Joined Kochi A on 5 Oct on a reduced fee schedule, second installment due today. | Batch detail (joined date), Orders, Enrollments (access from 5 Oct), Attendance (see known gap 1) |
| **Sanjay Gopinath** | Moved from Calicut to Kochi on 1 Sep; mentor changed the same day; one stray punch with his old Calicut card on 25 Nov. | Student 360 batch/mentor history, Attendance mapping, unmapped/revoked punches |
| **Bilal Ahmed** | Withdrew 20 Nov: access revoked, relieved from the hostel with the deposit refund pending, ₹20,000 refunded and ₹18,000 refund still pending. | Batch detail activity, Refunds, Residences, Orders, Attendance (stops 20 Nov), Alumni (see known gap 4) |
| **Kavya & Karthik Ramesh** | Twins under one parent account. Karthik is weak in Physics, retook the Physics chapter test, was moved to the Physics mentor, used SIBLING10. | Parent Profiles (two children), Exam report sections, Mentor history, Orders (voucher) |
| **Joel Varghese** | NRI father in Dubai (+971); paid by SWIFT; open ticket asking for a receipt in AED. | Parent Profiles, Orders, Support inbox |
| **Tharun Shibu** | Blocked for misconduct on 6 Nov; his father's WhatsApp thread turned abusive and is blocked. | Students (blocked), Login Attempts, Support inbox (Unblock needs the right permission) |
| **Rizwan K** | Bounced cheque, fee overdue, course access revoked 10 Nov. | Orders, Batch detail (pending access), Alumni (see known gap 4), Support |
| **Ebin Jose** | In the online batch but never paid, so access is still pending. | Batch Students (Waiting for access), Orders (unpaid checkout) |
| **Vaishnavi Anil / Ayisha Beevi** | Full scholarships: zero-value orders. Fathima Nasrin and Jiya Rose have 50%. | Orders, Commerce Reports |
| **Mariam D'Souza** | Apostrophe in the name; library book 11 days overdue after one extension. | Search, CSV/PDF exports, Library |
| **Anjali Sasidharan Pillai Kunjukrishnan** | Very long name. | Tables, cards, iCard Generator, PDFs |
| **Devika Rajan** | No email, no photo, no address, no admission form. | Student 360, iCard Generator, Students |
| **Jishnu Prakash** | Card replaced; punches from the new card arrive unmapped since 16 Nov. | Attendance Mapping → Unmapped punches |
| **Alan Thomas** | Alumnus (IISER Pune); younger sister Riya Thomas is in Kochi A under the same parent account; referred a lead. | Alumni, Parent Profiles, Leads |
| **Rahul Raj** | Did not qualify in 2026; repeating with the online batch. | Alumni (not listed), Batch Students (online) |

## Area guides

Each lists, page by page, what to search, what you should see, the edge cases
worth trying and which story rows are safe to change:

- [People: batches, students, parents, staff, leads, admissions, logins](demo-scenarios/people.md)
- [Academics: catalog, courses, question banks, exams, quizzes, recap, DPP, notes, eBooks, videos](demo-scenarios/academics.md)
- [Attendance: punches, calendar, monthly report, schedules, live classes, mentor sessions](demo-scenarios/attendance.md)
- [Learning: enrollments, results, Batch Performance, alumni, Student 360, survey answers](demo-scenarios/learning.md)
- [Commerce: orders, payments, refunds, deliveries, stock, hostel, leaves, library, payouts](demo-scenarios/commerce.md)
- [Support: inbox, tickets, reports, WhatsApp logs, feedback, broadcasts, parent side](demo-scenarios/support.md)
- [Tools: holidays, email templates, vouchers, bot, social posts, forms, surveys, signage, assets, library](demo-scenarios/tools.md)

## Known gaps found while seeding (not fixed)

These are real page behaviours the data exposes; they are worth deciding on.

1. **Late joiners and transfers count as absent before they joined.**
   Pranav (joined 5 Oct) and Sanjay (moved 1 Sep) show 0% for August in Kochi
   A on the monthly report and Batch Performance.
2. **A transferred student's history leaves the old batch's report** once he
   is no longer a member there (Sanjay's Calicut punches).
3. **Student Detail always shows "—" for address**: it reads a column that
   does not exist; addresses live in the admission form.
4. **`/alumni` also lists current students whose paid access was revoked**
   (Rizwan, Bilal), because any revoked paid course with no current one counts.
5. **The batch list's "pending access"** counts a revoked student the same as
   one never given access.
6. **Batch Performance labels quiz sections "General"** instead of by subject.
7. **Digital Signage** labels a loop or alert whose centre no longer exists as
   "All branches", and its screens "Unknown branch".
8. **Support inbox** has a "Re-opened" filter, but the API never reports that
   status, so a re-opened ticket shows as In Progress.
9. **Admin-created all-centre holidays** on 26–28 Nov 2026 (not story rows)
   remove those days for every batch, story ones included.

## What the app has no place for (so it is not in the data)

Audio Recall (its table's migration has not been run locally), photos (the
only existing images are real people's), testimonials, lead statuses
"duplicate" / "not reachable" (kept in lead notes), warden accounts, ticket
star ratings, saved messaging audiences, parent notices, library overdue fines
and holds, hostel "returned at", deposit-refund status, asset assignees and
warranty dates, app banners, email bounce status (shown as failed).
