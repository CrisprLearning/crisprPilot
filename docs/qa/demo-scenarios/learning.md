# Learning: course access and every student's academic history

Seeded by `Database\Seeders\Story\StoryLearningSeeder` (crispr-api), removed by `StoryLearningResetSeeder`.
Needs the people, academics, catalog and tools story seeders first. Student keys `STORY-NNN`, mobiles `71000000NN`.
Scores are shares of the paper's total; exact marks can move by a few points if the seeder is re-run after a reset (it is repeatable, not hand-typed).

## Batch Performance — `/batch-performance`

Pick batch **IAT 2027 Kochi - Morning A** (or open `/batch-performance?batchIds=<id>`).
- Header: course **IAT 2027 Complete Classroom Program**, 21 students of 24 seats, batch score ~58% "Good", nobody under "Not scored yet".
- **Toppers**: 1 Aadhya Menon (~87%), 2 Vaishnavi Anil (~73-75%), 3 Fathima Nasrin (~71%, the improver).
- **Improved**: Fathima Nasrin (about +14 points against her previous five tests).
- **Needs attention** (under 50%): Hridya Suresh (declining, ~41%, about -20 points), Karthik Ramesh (weak in Physics, ~43%), Yadu Krishnan (skips tests, leaves quizzes blank, ~30%).
- Pranav Unnikrishnan (joined 5 Oct) counts only 2 tests and has no delta.
- Recent tests: AITS 03 sat by 19 of 21 (Bilal has left, Tharun is blocked), the open quiz "Daily Concept Check: Motion in a Straight Line" by only ~7 so far — the banner says "Only 7 of 21 sat the latest test".
- How they answer: Easy questions ~90% right, Medium ~65%, Hard ~35%; marks lost to negatives ~6 per test.
- Learning on the app: lectures ~55-60% watched, every student started; app activity chart over the last 30 days; Tharun Shibu shows almost no activity after 5 Nov.

Other batches:
- **IAT 2027 Calicut - Regular**: Afra Nizar on top (~88%), Parvathy Nair 2nd, Amina Rasheed (improver, about +18) 3rd; Malavika Unni (declining) under 50% with about -24; Harikrishnan V improving (weak in maths early on).
- **NEST 2027 Kochi - Evening B**: Adithyan S on top (~85%); Kiran Babu (declining) and Rohan Das (weak in Biology) under 50%. Only two NEST papers so far, so most of the score is quizzes.
- **IAT 2027 Online - Weekend**: Aarush Mehta on top, Hanna Fathima 2nd (improver, quiz enthusiast); Ebin Jose has 1 test (a free previous-year paper) and no course access.
- Pick the course **IAT 2027 Complete Classroom Program** with no batch: both Kochi Morning A and Calicut appear together.

## Batch detail — Batches → open a story batch

- **Courses** tab: Kochi Morning A and Calicut → IAT 2027 Complete Classroom Program + IAT 2027 All-India Test Series; NEST Evening B → NEST 2027 Evening Program + NEST 2027 Mock Test Series; Online Weekend → IAT 2027 Online Weekend Program + IAT 2027 All-India Test Series; IAT 2026 Kochi - Concluded → IAT 2026 Final Lap Crash Course.
- Online Weekend shows **1 pending access**: Ebin Jose has neither course. Calicut also shows 1: Rizwan K (access revoked on 10 Nov for non-payment).
- **Activity** tab (Courses / Access filters): "course linked" on the link days in June/July; Kochi Morning A has "access granted" for Pranav Unnikrishnan (5 Oct) and Sanjay Gopinath (1 Sep, transferred from Calicut); Calicut has "access revoked" for Rizwan K (10 Nov).
- Members list: Bilal Ahmed's access is revoked (left on 20 Nov).

## Exam Attempt Report — `/exam-attempt-report?exam=<id>` (or Exams → an exam → attempts)

- **IAT AITS 03 - Full Mock** (22 Nov): ~43 completed, 0 in progress; top three Afra Nizar 204/240, Aarush Mehta and Aadhya Menon 199. Toppers' strike rate above 90%.
- **IAT AITS 02 - Full Mock** (11 Oct): Gautham Krishna's attempt **timed out** (time taken = the full 180 min).
- **IAT Chapter Test - Physics** (6 Sep): Karthik Ramesh has **two attempts** (6 Sep ~23/80, retaken 8 Sep ~34/80; re-attempt allowed after 48 h). Nandana Prasad has none (ill in September).
- **IAT AITS 00** (inactive, withdrawn): attempts made on 12 Jul are still listed.
- **IAT 2025 / 2024 - Previous Year Paper**: practice attempts, Hanna Fathima twice on 2025; **in progress** right now: Aadhya Menon (2025) and Hanna Fathima (2024), started minutes before the seeder ran. After 3 hours they are past their end time but stay "in progress" until the student comes back (the app closes them then).
- Open one attempt report: section-wise marks for Biology, Chemistry, Mathematics, Physics; Karthik's Physics section is ~30%, Rohan Das's Biology ~30%, Harikrishnan's Mathematics low early in the year.
- Skippers: Yadu Krishnan sat only AITS 00 and AITS 02. Ivan Philip stops after AITS 02 (dropped off). Rizwan K has nothing after 10 Nov; Pranav nothing before October.

## Quizzes — Quizzes → a story quiz → attempts / report

- STYDC01-04: most of the four 2027 batches, inside the 19:00-21:00 window. Yadu Krishnan starts every quiz and leaves most questions blank (strike rate fine, score low).
- **STYDC05** (open now): ~25 submitted, **3 in progress** (Gowri Shankar, Swathi Lakshmi, Christo Johnson).
- **STYOPEN1** (multiple attempts): Hanna Fathima 3 attempts (3 Oct, 8 Nov, 1 Dec), Fathima Nasrin 2, Aarush, Yadu, Divya 1 each.
- STYWK01 and STYDC06 are upcoming: no attempts.

## Enrollments — `/enrollments`

Search `story.crispr` or a name:
- `Rizwan K` → IAT 2027 Complete Classroom Program and All-India Test Series **Suspended** (since 10 Nov), Previous Year Papers (Free) Active.
- `Bilal Ahmed` → classroom program and test series Suspended (20 Nov).
- `Ebin Jose` → only IAT Previous Year Papers (Free), Free, Active.
- `Alan Thomas` → IAT 2026 Final Lap Crash Course, Premium, **Expired** 10 May 2026.
- `Vaishnavi Anil` → NEST 2027 Mock Test Series, Premium, granted directly (not through a batch), expires 31 May 2027.
- `Sanjay Gopinath` → enrolled 8 Jun (through Calicut), still Active, expires with Kochi Morning A (30 Apr 2027).
- `Pranav Unnikrishnan` → enrolled 5 Oct 2026.
- Filter Access = Free → 50 story rows of the free previous-year papers, expiring a year after they were taken. Every story row's source is **Granted** (batch or admin access carries no order id; purchases belong to the commerce area).

## Alumni — `/alumni`

- Alan Thomas, Bhagya Lakshmi, Gokul Das, Merin Jose, Sana Fathima: last course "IAT 2026 Final Lap Crash Course", ended 10 May 2026, with their results (ranks 312, 88, 640, 455; Merin has none yet → "+ Add result").
- Rahul Raj (also of the 2026 batch) is **not** listed: he is repeating with the online batch, so he has a current paid course.
- Bilal Ahmed and Rizwan K **are** listed (see Edge cases).

## Student 360 — `/student-360?id=<id>`

- Hridya Suresh: quiz scores falling 63 → 70 → 70 → 38 → 20; exam percentiles drop to the bottom on AITS 03; two courses.
- Aadhya Menon: top every test; PYQ solved count; one exam in progress.
- Fathima Nasrin / Amina Rasheed / Hanna Fathima: rising trend.
- Divya Bharathi: lectures nearly all watched (recorded-lecture binger); Cyril Antony too (misses live classes, watches recordings).

## Surveys (answers) — Tools → Surveys → a story survey → responses

- Mid-term course feedback: ~43 answers, ~15 anonymous; declining/struggling students rate 2-3 and write about pace and falling scores.
- PTM slot booking (12 Dec): ~21 bookings; Joel Varghese's (Gulf parent) is Google Meet; Calicut students pick the Calicut centre.
- Hostel admission 2027: hostellers say "Yes, definitely" and rate the hostel; day scholars mostly "No".
- Orientation week feedback (closed in June): ~29 answers, some anonymous. Library timings (paused): 5; Onam volunteers (recalled): 6.

## Edge cases to try

- `/alumni` lists **Rizwan K** (access revoked for non-payment) and **Bilal Ahmed** (withdrew): the page counts any paid course with no current one, so a suspended student shows up as an alumnus. Probably not intended.
- Batch list "pending access" counts a revoked student (Rizwan) the same as one never given access (Ebin).
- Grant access on Online Weekend for Ebin Jose (safe to change) → pending goes to 0; revoke again from the members list.
- Restore Rizwan K's suspended enrollment on `/enrollments` → he leaves `/alumni`. Suspend it again afterwards.
- Try linking a course to **IAT 2026 Kochi - Concluded** → refused: the batch has concluded/archived.
- Batch Performance with the archived 2026 batch by id: no 2026 tests exist, so it shows "no tests".
- The running PYQ and quiz attempts are frozen at the seeding moment; re-running the seeder after a reset makes fresh ones.
- Batch Performance's "General" subject is the quizzes' single section name.

Safe to change: any story enrollment, attempt or survey answer (a reset + re-seed puts them back). Not seeded: class note views (the app does not track them), star ratings (`feedbacks` belong to the support area), form submissions, Audio Recall.
