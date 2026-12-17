# Attendance, timetables, live classes and mentor sessions: demo scenarios (2026-27 story)

Seeded by `StoryAttendanceSeeder` in crispr-api (`database/seeders/Story/`). Remove with `StoryAttendanceResetSeeder` (run it before `StoryPeopleResetSeeder`).

```
php artisan db:seed --class="Database\Seeders\Story\StoryAttendanceSeeder"
php artisan db:seed --class="Database\Seeders\Story\StoryAttendanceResetSeeder"
```

Run it after `StoryPeopleSeeder`, the holidays seeder and the academics seeder. Class days come from the batch timings minus the institutional holidays in the database **when the seeder runs**. If the holidays change, reset and seed again. Today's punches exist only up to the time of the run. Running it again later the same day adds the punches that have come due since, and running it on a later day adds the days in between. "Live now" and "starts in an hour" are relative to the run, so reset and seed again before a demo.

The numbers below are from a run on 4 Dec 2026 with the story holidays plus the admin-made all-centre "Holiday" on 26–28 Nov. Percentages for November and earlier stay the same between runs. December changes every day.

Biometric ids: each student's id on the centre device is `7000 + student number` (Aadhya STORY-001 = `7001`, Afra STORY-035 = `7035`).

## Offline Attendance list (`/offline-attendance`)

- **Today**, all batches. Before 8:45 am every Kochi Morning A student without a punch is **Not punched in yet** with "Absent if no punch by 8:45 am". Calicut's cut-off is 9:15 am and Evening B's is 4:15 pm. Reload after a cut-off: the ones still without a punch turn **Absent**. Later in the day the Morning A and Calicut students who came are **Present** with check-in and check-out times.
- Range **1–30 Nov**, search `Gautham Krishna` → several **Absent** rows that still show a check-in time after 8:45 (punched in late). Late counts as absent. The "late" count in the header includes them.
- Search `Jishnu Prakash`, range 16 Nov – today → **Absent** on every class day. His punches reach the console only as unmapped punches (see below).
- Search `Hridya Suresh`, range 13–16 Nov → Absent on 13, 14 and 16 Nov (home leave). 15 Nov is a Sunday.
- Search `Sneha Mohandas`, from 27 Nov → Absent every class day. Her leave ended on 30 Nov and she has not come back.
- Search `Bilal Ahmed`, today → nothing: he withdrew on 20 Nov and left the batch. Range **1 Oct – 30 Nov** → his Present and Absent rows up to 20 Nov (for example Absent on 5 and 6 Oct), and nothing after it. A student who left stays on the days they were in the batch.
- Range `7 Nov 2026` (Kochi Staff Training Day): **Aadhya Menon** and **Adithyan S** are Present with the holiday's name beside them. Nobody is Absent at Kochi that day.
- Range `20–21 Oct` (Mahanavami, Vijayadashami): **Afra Nizar** and **Sreelakshmi T** came to the Calicut centre on both days. Aadhya and Adithyan came on 21 Oct.
- Filter Location **Crispr Calicut Centre**, status Absent, range 1–30 Nov → **Anurag Ravindran** fills most of the list.
- A row of a student with a linked parent shows "Notify parents". Story rows that were already notified show **parent notified** with the time and the class teacher's name.

## Calendar view (`/offline-attendance` → ⋮ → Calendar View)

- Month **November 2026**, student **Hridya Suresh** → Sundays and 7 Nov (Staff Training Day) and 26–28 Nov (Holiday) are yellow holidays. 13, 14 and 16 Nov are red (leave). Several other red days show the October–November decline.
- **Nandana Prasad**, **September 2026** → red from 14 to 24 Sept: 9 class days in a row, with 20 Sept (Sunday) and 21 Sept (Sree Narayana Guru Samadhi) inside as holidays. The rest of September is green.
- **Muhammed Shahin**, **October 2026** → red 26–31 Oct (State School Athletics Meet).
- **Aadhya Menon**, any month → all green, never late. 7 Nov and 21 Oct are green on a holiday.
- Pick up to 5 people at once, for example the twins **Kavya Ramesh** and **Karthik Ramesh**, to compare them.

## Monthly report (`/offline-attendance` → ⋮ → Download Monthly Report; also Batch detail → Attendance)

Kochi Morning A, **November 2026**: 21 working days. Holidays H on 1, 7, 8, 15, 22 and 26–29 Nov.

| Student | Present | Absent (late) | % |
|---|---|---|---|
| Aadhya Menon | 21 | 0 | 100, plus 1 holiday-present (7 Nov) |
| Vaishnavi Anil | 21 | 0 | 100 |
| Gautham Krishna | 14 | 7 (5 late) | 66.7 |
| Hridya Suresh | 9 | 12 (1 late) | 42.9 |
| Sneha Mohandas | 16 | 5 | 76.2 (absent from 27 Nov) |
| Tharun Shibu | 5 | 16 | 23.8 (blocked on 6 Nov, not attended since) |

- Kochi Morning A, **September 2026**: Nandana 15 / 9 → 62.5%. Gautham 45.8% with 12 late.
- Kochi Morning A, **October 2026**: Muhammed Shahin 70.8% (absent 26–31 Oct). Pranav Unnikrishnan "Joined 05 Oct 2026": 1 and 3 Oct are grey "–" (not in the batch), then 17 present and 5 absent of his own 22 working days → 77.3%.
- Kochi Morning A, **November 2026** also lists **Bilal Ahmed** "Left on 20 Nov 2026": 15 present, 1 absent of 16 working days (93.8%), and "–" on the class days after he left. He is not on the December report.
- Kochi Morning A, **August 2026**: 20 rows. Pranav (joined 5 Oct) and Sanjay Gopinath (moved in on 1 Sept) are not on it.
- Calicut Regular, **June to August 2026** lists **Sanjay Gopinath** "Left on 01 Sep 2026" with his Calicut punches (August: 18 present, 3 absent → 85.7%). From September he is on the Kochi Morning A report instead (September: 20 present, 4 absent).
- Calicut Regular, **November 2026**: Anurag Ravindran 45.5% (about 55% over the year), Jishnu Prakash 54.5% (absent from 16 Nov), Malavika Unni 63.6%, Sreelakshmi T / Christo / Vishnu 100%.
- Calicut Regular, **December 2026**: 14–18 Dec are H (break for the school half-yearly exams).
- NEST Evening B, **October 2026**: Basil Eldho 68.4% with 5 late (school clash), Kiran Babu 63.2%, Swathi Lakshmi 100%. Saturdays are blank: there is no Saturday class.
- Today's column is **N** (not punched in yet) until the batch's cut-off.

## Attendance Mapping (`/attendance-mapping`)

- Search `70` → one mapping per classroom student at their centre, keys 7001–7050.
- Revoked: **Sanjay Gopinath** `7114` at Calicut (revoked 1 Sept, transfer; his active Kochi key is `7014`), **Jishnu Prakash** `7042` at Calicut (revoked 16 Nov, re-enrolled), **Bilal Ahmed** `7021` (20 Nov, withdrew), **Tharun Shibu** `7016` (6 Nov, blocked). Revoked by the class teacher.
- **Unmapped punches** tab (open): key `7142` at Crispr Calicut Centre, "Unknown key", 9 days from 16 Nov to 3 Dec, plus today's once he punches. Key `7114` on 25 Nov, "Revoked mapping" (Sanjay visited the Calicut centre).
- **Write action, safe**: map `7142` to **Jishnu Prakash** at Crispr Calicut Centre, then **Apply** his unmapped punches. The days turn Present in the list and calendar. The reset removes it all.

## Attendance Capture Locations (`/attendance-capture-location`)

- Three story rules: Kochi Morning A and NEST Evening B → Crispr Kochi Centre; Calicut Regular → Crispr Calicut Centre. The online batch has none.

## Notification log (`/offline-attendance` → ⋮ → Notification Log)

- 74 story rows, all **manual**, sent by the class teacher. Nothing was really sent, and no campaign is linked.
  - Anurag Ravindran: 35 (since July, by Shabna Rahman)
  - Malavika Unni and Kiran Babu: 12 each (since mid-October; Joseph Kuriakose for Kiran)
  - Hridya Suresh: 11 (November, by Lakshmi Narayanan)
  - Sneha Mohandas: 3 (1–3 Dec)
  - Gautham Krishna: 1 (a late day)
- Filter Batch **IAT 2027 Calicut - Regular**, search `Anurag` → his rows, latest first.
- **Notify Parents** for a story absentee today sends a real WhatsApp campaign. Try it only against the mail/WhatsApp sink (see the e2e memory) or not at all. Re-sending for a day already logged is skipped as "already notified".

## Batch detail → Attendance tab, Batch Performance, parent app

- These read the same rule. Batch Performance (`/batch-performance`) for Calicut Regular → attendance 84%, 3 students with low attendance (Anurag Ravindran, Jishnu Prakash, Malavika Unni).
- Parent app (herosPortal, not checked in this pass) for parent `7100001038` (Anurag's father) should show the same absences (`ParentAttendanceService` reads the same rule).

## Schedules list (`/schedule-list`) and calendar (`/schedules`)

- One schedule per batch and class day, from **1 Nov 2026 to 15 Jan 2027**. Names look like "Kochi Morning A — 05 Dec". Sundays and centre holidays have none. The online weekend batch has Saturday and Sunday schedules.
- Up to 11 Dec they are **Published**. From 12 Dec on they are **Draft**.
- Today (Fri 4 Dec): Kochi Morning A (4 events: Physics, Maths, quiz, week review), Kochi Evening B (3), Calicut Regular (4).
- **Sat 5 Dec, Kochi Morning A**: the long day with 8 events from 8:00 am to 4:30 pm. It has a briefing, four lectures (Rahul Krishnan, Fathima Beevi, Dr. Deepa Menon, Vinod Pillai), a quiz, a recorded lecture and doubt clearing.
- **Sat 5 Dec, Online Weekend**: "Live: Mathematics - Limits and Derivatives" (Live Stream linked to its live class), a recorded lecture from the IAT 2027 Online Weekend Program, and a quiz.
- **Thu 10 Dec**: **Kochi - Chemistry Lab** is used by Morning A 10:15–11:45 and by Evening B 4:00–5:30 pm (titration practical). The bookings don't overlap, so there is no clash. Filter Venue = Kochi - Chemistry Lab to see both.
- **Fri 25 Dec (Christmas)**: a **Draft** "Kochi Morning A — 25 Dec" with an optional revision session and a quiz. The calendar shows the Christmas holiday badge on that day.
- **Fri 15 Jan 2027**: "Calicut Regular — 15 Jan" is a **Draft with no events**.
- Event types present: Classroom Lecture, Discussion (doubt clearing / test review), Online Exam (Saturday weekly tests from the story IAT series), Offline Exam (Calicut's monthly OMR test on the last Saturday: 28 Nov is a holiday, so look at **26 Dec**), Online Quiz (story Daily Concept Checks), Recorded Lecture (story course chapters) and Live Stream.
- **AITS 03** (Sun 22 Nov) and **AITS 04** (Sun 20 Dec) appear for the online batch at 2:00–5:00 pm. The classroom batches have no class on those Sundays.
- Weekly tests on Saturdays for Morning A and Calicut: Physics and Biology chapter tests, and the IAT 2024 and 2025 papers.
- **Write actions, safe on story drafts**: publish "Kochi Morning A — 12 Dec", move an event, or add an event that overlaps another to see "Event clashes with …". Publishing a past date is refused. Changing a published schedule is refused until you unpublish it.

## Live Class Scheduler (`/live-class-scheduler`)

Search `Weekend Live` or the titles below. Every status appears:

- **Completed** (YouTube webinar, 1h 30m, rating 4.1–4.8): every Saturday and Sunday from 3 Oct to 29 Nov at 10:00 am, e.g. "Weekend Live: Biology - Body Fluids and Circulation" (22 Nov).
  - Attendance: Aarush Mehta and Bhavya Reddy are at almost all of them. Cyril Antony comes rarely and joins about 30 minutes late (Gulf time). Ivan Philip attended nothing after October. Ebin Jose never attended.
  - Chat: doubts and the host's replies. Activities: a closed poll and a closed checkpoint quiz with answers.
- Completed **Meet classrooms**: "Evening B Doubt Clearing over Meet: Thermodynamics" (last Sunday, host mentor Joseph Kuriakose) and "Morning A Biology Doubt Hour over Meet: Plant Physiology" (22 Nov).
- **Live now**: "Problem Solving Live: Rotational Motion (guest session)" (Prof. Anand Subramaniam). It started about 12 minutes before the seed, with 5 students in, chat, an **open poll** and a draft quiz. The room tidies away students who stop sending heartbeats, so after a minute the online count drops to 0, while attendance keeps their stays.
- **Starts in about an hour**: "Doubt Clearing: Electrostatics (extra session)" (Meet, Rahul Krishnan).
- **Overdue, never started**: "Extra Class: Matrices and Determinants". It was scheduled yesterday at 7:00 pm and is still Scheduled.
- **Upcoming**: weekend classes from 5 Dec to 10 Jan, and "Calicut Revision over Meet: Organic Chemistry Basics" (Sunday 6 Dec, 6:00 pm, ask to join).
- **Cancelled**: "Weekend Live: Chemistry - Chemical Kinetics" (27 Dec). **Created** (stream not set up): "Weekend Live: Physics - Electric Charges and Fields" (9 Jan).
- Write actions: **Launch** a story scheduled webinar works without YouTube (go-live is automatic locally) and so does **End**. Cancel one, or rotate the host link. "Provision YouTube" on the Created class fails because YouTube is not connected locally. This is expected.

## Live Class Activity Planner (`/live-class-activity-planner`)

- Pick a completed weekend class → poll "How was the pace of today's class?" (mostly "Just right") and quiz "Checkpoint: …" with three questions, both **Closed**, with answer counts and an average score.
- Pick the next two weekends' classes or the Meet sessions → the same two activities as **Draft**. Edit or delete them (safe).
- The live-now class has a **Published** poll "Which part should we spend more time on?" with 3 answers.

## Mentor Sessions (`/mentor-sessions`)

- **Live now**: "Friday night check-in: how is the week going?" (Lakshmi Narayanan, Morning A, 9 joined).
- **Scheduled**:
  - "December plan: AITS 04 and the Christmas break" (Sunday, Lakshmi with co-host Joseph Kuriakose, Morning A + Evening B)
  - "Online batch: planning the January mocks" (Arjun Varma)
  - "Calicut mentor circle: December check-in" (Shabna Rahman)
- **Ended** with engagement:
  - "Calicut mentor circle: October / November check-in"
  - "Exam stress, sleep and the last six months" (17 joined, peak 15)
  - "How to review your AITS paper"
  - "NEST or IAT? Choosing where to put your effort"
  - "Last-week strategy before IAT 2026" (host **Thomas Mathai**, now an inactive mentor)
- **Cancelled**: "Parents and mentors: questions on the term report". It is hidden from the list, as the app does with cancelled rooms. It is visible only in the database.
- Joining or ending a room asks getstream for a token. getstream is not configured locally, so expect "not configured". Ending the live room still works.

## Edge cases to try

- **Late joiner and transfer**: a student's class days in a batch run only while they were a member of it (joined date to the day before they left). Before joining and after leaving they are "not in the batch": never Absent, and outside every percentage. Check it on the monthly report (above), the daily list, the calendar view (Sanjay: Calicut rows up to August, Kochi rows from September; Pranav: "Not in batch" on 1 and 3 Oct, the class days before he joined; Bilal: "Not in batch" on the class days after 20 Nov), Batch detail → Attendance (Pranav 40 present / 6 absent up to 3 Dec, not 0% for the months before he joined) and Batch Performance (Sanjay's year counts both batches: 117 present, 34 absent on 17 Dec). A membership with no join date recorded (older data) counts from the batch's start, as before.
- Morning A on a Kochi Sunday or on 7 Nov: no Absent rows; holiday name shown.
- A student with an apostrophe: search `Mariam D'Souza` in the list and the calendar. Long name: `Anjali Sasidharan Pillai Kunjukrishnan` in the monthly report table.
- The 26–28 Nov "Holiday" rows were made by an admin account, not by the story (Institutional Holidays shows them as "All centres · added by <that admin>"). They remove those class days for every story batch. The online batch's live class on Sat 28 Nov still ran, but it has no schedule that day.
- Class teacher view (not checked): a story class teacher (MENTOR, e.g. `lakshmi.narayanan@story.crispr.test`, signed in with a locally issued token) should see only their own batch in the list and the log.
- Range longer than 92 days in the list is refused.
