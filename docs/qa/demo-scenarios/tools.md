# Tools, marketing and configuration: demo scenarios (2026-27 story)

Seeded by `StoryToolsSeeder` in crispr-api (`database/seeders/Story/`), after `StoryPeopleSeeder`. Remove with `StoryToolsResetSeeder` (run it before `StoryPeopleResetSeeder`).

```
php artisan db:seed --class="Database\Seeders\Story\StoryToolsSeeder"
php artisan db:seed --class="Database\Seeders\Story\StoryToolsResetSeeder"
```

Story rows carry `createdBy = story-demo-seeder` (email log rows: `sentBy = story-demo-seeder`). Nothing was sent anywhere: emails, broadcasts and social shares are rows only. Centres: **Crispr Kochi Centre** and **Crispr Calicut Centre**.

## Institutional Holidays (`/institutional-holidays`)

- Centres = All centres, open **December 2026**: Sundays 6, 13, 20, 27 show "Sunday · Crispr Kochi Centre, Crispr Calicut Centre"; 14–18 Dec "Break for school half-yearly exams · Crispr Calicut Centre"; 25 Dec "Christmas · All centres".
- Open **August 2026**: 15 Independence Day; 25 First Onam (Uthradom), 26 Thiruvonam / Milad-i-Sherif, 27 Third Onam (Avittam), 28 Fourth Onam / Sree Narayana Guru Jayanthi, all "All centres".
- **October 2026**: 2 Gandhi Jayanthi, 20 Mahanavami, 21 Vijayadashami. **September**: 4 Sree Krishna Jayanthi, 21 Sree Narayana Guru Samadhi. **June**: 26 "Muharram (expected)".
- **January 2027**: 1 New Year, 2 Mannam Jayanthi, 14 "Kozhikode local holiday - Thali Mahotsavam" (Calicut only), 26 Republic Day.
- **March 2027**: 6 "Maha Shivaratri (expected)", 10 "Ramzan / Eid ul-Fitr (expected)", 25 Maundy Thursday, 26 Good Friday, 28 Easter. **April**: 14 Vishu / Dr. B. R. Ambedkar Jayanthi. **May**: 1 May Day, 17 "Bakrid / Eid al-Adha (expected)".
- Kochi only: **20 Jul 2026** "Kochi Centre Anniversary", **7 Nov 2026** "Staff Training Day - new LMS and biometric rollout".
- Pick centre **Crispr Calicut Centre** only → 20 Jul is a normal day there, 14–18 Dec are holidays; pick **Crispr Kochi Centre** → the reverse.
- Lunar-calendar festivals are expected dates (the 2027 government list was not out); the names say "(expected)".
- November 2026 also shows older non-story all-centres rows (Sundays and "Holiday" on 26–28 Nov) recorded by an admin before the story; they apply to the story centres too. The month list tags each all-centres holiday "All centres" and says who added it ("added by" and the admin's name); story rows read "added by System (story-demo-seeder)".

**Edge cases to try**
- Mark 6 Jan 2027 for Kochi only, then remove it again (safe).
- Remove "Christmas" for Calicut only → the all-centres row splits into per-centre rows for every other centre (expected behaviour; mark it again for All centres to put it back).
- "Mark all Sundays as Holidays" for June 2027 → adds rows outside the story year (not story rows; remove them by hand).
- Rename 7 Nov at Kochi; the attendance and schedule pages should follow.

**Safe to change:** every story day above (reset removes all rows created by the story seeder). Do not remove the 26–28 Nov rows: they are not story rows.

## Email Templates (`/email-templates`)

**Templates tab** (after the ten System templates, type Custom):
- `ABSENCE_ALERT_PARENT` "Absence alert to parent": placeholders parentName, studentName, batchName, date, cutoffTime, absentCount, classTeacher, centreName, centrePhone. Active.
- `EXAM_RESULT_PUBLISHED` "Exam result published", `FEE_INSTALLMENT_REMINDER` "Fee installment reminder" (amount, dueDate, lateFeeNote…), `HOSTEL_LEAVE_DECISION` "Hostel leave decision" (decision, wardenName, remarks, curfew). Active.
- `LIBRARY_OVERDUE_NOTICE` "Library book overdue" → **Inactive** (switched off).
- Open any of them → the preview renders with the defaults (e.g. "Dear Parent, … Crispr Learning").

**Sent Emails tab** (36 story rows over the last ~4 weeks, all to `@story.crispr.test`):
- Search `story.crispr.test`, status **Failed** → 3 rows: two fee reminders to `kunhalavi.k@story.crispr.test` (Rizwan K's father) with "The mail service refused the email (HTTP 400)" (a bounced address: the app has no separate bounce status), and one absence alert to `ravindran.k@…` with a connection failure.
- Filter template `ABSENCE_ALERT_PARENT` → Anurag Ravindran's father every few class days ("Anurag Ravindran was absent from class on …"); never on a Sunday or holiday. Also Gautham Krishna, Hridya Suresh, Kiran Babu (16:20, evening batch) and Basil Eldho.
- Filter `FEE_INSTALLMENT_REMINDER` → seven reminders 6 days ago, then three "(overdue)" ones 2 days ago to Gautham, Kiran and Rizwan's parents. Amounts follow the catalog: classroom students "Third installment of IAT 2027 Complete Classroom Program of ₹38,000.00" (₹40,000 + ₹40,000 + ₹38,000 = ₹1,18,000); Kiran Babu (NEST) "Second installment of NEST 2027 Evening Program of ₹30,000.00" (₹35,000 + ₹30,000 = ₹65,000).
- Filter `EXAM_RESULT_PUBLISHED` → nine November Monthly Test results sent by Nisha Thomas (Aadhya Menon 168 / 180, rank 1; Karthik Ramesh 97 / 180). Open Mariam D'Souza's row → apostrophe address `mariam.dsouza@…`.
- Filter `HOSTEL_LEAVE_DECISION` → Hridya Suresh approved then **rejected** ("third weekend leave this month"), Muhammed Shahin approved for the state athletics meet, Sneha, Abhinav.
- One `PAYMENT_LINK` (Irfan Ali, NEST 2027 Evening Program, Second installment ₹30,000.00) and one `STUDENT_EMAIL_VERIFICATION` (Pranav Unnikrishnan, code masked, sent by the student).

**Edge cases to try**
- New template with id `ABSENCE_ALERT_PARENT` → refused ("Another template already has this id").
- Edit `FEE_INSTALLMENT_REMINDER` and use `{{penalty}}` without a default → refused.
- Switch `LIBRARY_OVERDUE_NOTICE` on and off (safe). Delete a story template (safe; reset would remove it anyway). System templates cannot be deleted.
- Do **not** "send test" to a real address against :3004 (ZeptoMail is live locally).

## Web Content Manager → Discount Codes (`/web-content-manager`)

Auto-enrollment mappings at the top are live configuration and were not touched.
- `EARLYBIRD27` Percentage 15%, valid until 31 Jul 2026, Unlimited → **EXPIRED**. Min order ₹25,000.00, max discount ₹7,500.00.
- `SIBLING10` Percentage 10%, 31 Mar 2027, **4 Users** → ACTIVE. Open its users: Kavya Ramesh, Karthik Ramesh (twins), Riya Thomas, Ishaan Menon; once per student.
- `ALUMNI-REF` Fixed ₹3,000.00, 31 Jan 2027, **4 Users** → ACTIVE: Riya Thomas, Pranav Unnikrishnan, Gowri Shankar, Ameya Joshi. The "used" column fills only when the commerce story writes paid orders with this code (the voucher table has no usage-count column: the four listed students are the cap).
- `STAFFKID100` Percentage 100%, 31 May 2027, **1 Users** (Sreelakshmi T) → ACTIVE.

**Edge cases to try**
- Add code `SIBLING10` again → refused (already exists).
- Add a code valid until yesterday → refused ("Valid Until is in the past").
- Percentage 120 → refused. Revoke `STAFFKID100` (safe; reset removes it).

## WhatsApp Bot (`/whatsapp-bot`)

**Menu & Rules** (bottom of the list; not in a menu, so the numbered menu is unchanged; rule "all of these"):
- `2027 fee structure` (fee|fees|… + 2027: the catalog prices, plus GST: classroom ₹1,18,000 or ₹40,000 / ₹40,000 / ₹38,000; NEST evening ₹65,000 or ₹35,000 / ₹30,000; online weekend ₹29,999; IAT test series ₹2,999; NEST mock series ₹1,499), `Hostel 2027 - fees and rooms` (lead capture, High: Boys ₹9,500 / Girls ₹10,000 a month, deposit ₹5,000), `Batch timings 2027`, `Holiday list 2026-27`, `Kochi centre location` and `Calicut centre location` (link replies), `Scholarship test 2027 + brochure` (PDF reply, lead capture High).
- What matches (checked with the bot's matcher, not by sending): "What are the fees for 2027?" → 2027 fee structure; "Is hostel available for girls?" → Hostel 2027; "batch timing please" → Batch timings; "holiday list" → Holiday list; "where is the kochi centre" → Kochi centre location; "scholarship test details" → Scholarship test.

**Resources**: `IAT 2027 brochure - fees, hostel and scholarship` (PDF, used by 1 option), `IAT / NEST 2027 batches (courses page)` (link, no option), the two Google Maps links (1 option each), `NEST 2027 brochure (not printed yet)` → **Inactive**.

**Edge cases to try**
- Delete the brochure resource → refused ("A menu option sends this resource").
- Add a contains rule with keyword `holiday list` while the story rule exists (different match mode, allowed); add another exact rule `hostel` twice → the second is refused.
- No conversations were seeded: do not run `whatsapp-bot:simulate` with real numbers (it creates leads and tickets).

**Safe to change:** the seven story options and five story resources.

## Social Posts — `/social-posts`

Eight story posts (authors Nisha Thomas, Hari Shankar, Ammu Prasad, Lakshmi Narayanan, Joseph Kuriakose) sit above the older QA posts. A post goes live as soon as it is saved: the module has no drafts or scheduled posts. What differs between posts is where else each one was sent.

- The top post is **Parent-teacher meeting for the IAT 2027 batches**, posted about 2 hours before the seeder ran. It has an "IAT 2027" chip and no channels.
- **Christmas holiday: centres closed on Friday, 25 December**, posted yesterday evening:
  - Facebook shows **Failed** with a **Retry** button and the error "…page access token has expired (code 190)…".
  - Web Updates shows **Not live yet**.
- **Admissions open: IAT and NEST 2028 batches at Kochi and Calicut**, posted 2 days ago:
  - It shows the "1 year online course 2027" banner image and a link to crisprlearning.com.
  - Instagram shows **Failed** with the error "…error 9004…".
  - Facebook shows **Posted**.
  - YouTube Community shows **To post manually**, with Copy text, Open YouTube Studio and **Mark as posted**.
- **IAT 2027: documents to keep ready…** (10 Nov) has the IAT document checklist image and an "IAT 2027" chip. YouTube Community shows **To post manually**.
- Click **Load More** to see the older posts:
  - **NEST 2027 mock test series starts on 4 October** (25 Sep) has a "NEST 2027" chip.
  - **Onam holidays: centres closed from 25 to 28 August** (20 Aug) has Web Updates "Not live yet".
  - **Alan Thomas, IISER Pune: …** (20 Jul) has Facebook Posted.
  - **IAT 2026 results: 41 Crispr students make it to IISERs** (8 Jul) has Facebook Posted, YouTube Community Posted and Web Updates.
- Filter by audience **IAT 2027** to see only the two IAT 2027 posts plus the "Everyone" posts the filter keeps, if it keeps them. Filter by **NEST 2027** to see the mock-series post.
- Search `Onam` to see one story post. Search `IISER` to see the results post and Alan's post.

Safe write actions on story posts:
- **Mark as posted** on the admissions or checklist post's YouTube row. That row then shows Posted.
- Edit the title or content of any story post. The post then shows "· Edited".
- Delete the Parent-teacher meeting post. The reset removes it anyway.
- **Retry** on a failed Instagram or Facebook row re-queues the publish job. Instagram and Facebook are not connected locally (the channels API says `available: false`), so the retry fails again and nothing is posted.

Edge cases to try:
- Create a post with Instagram ticked but no image. It is refused with "Instagram needs an image".
- Use a target URL without `https://`. It shows a field error.
- Pick type "Prep journey" but leave the year empty.
- Search with `%` or `_`. These are treated as literal characters.

## Mobile App Settings — `/mobile-app-settings`

Live app configuration is left untouched: versions, sliders and login countries. The story adds two preparation journeys for the next intake.

- Under Preparation Journeys, **IAT 2028 (IISER)** and **NEST 2028 (NISER)** are Active. The exam date column reads **June, 2028** (dates not announced: "datesUnsure"), while the other journeys show full dates.
- Turn off **Show Active Only** to also see **IAT 2026** as Completed. That row is not a story row (qa-seed).
- Note: Published Versions shows "—" and there are **No Sliders Configured** locally. This is the live config state, not story data.

Safe write actions:
- Edit IAT 2028: set the exam date to 2028-05-28 and untick "dates unsure". The column then shows 28-05-2028.
- Mark NEST 2028 as Completed, or delete it. The reset removes both story journeys either way.

Edge cases to try:
- Add another "IAT 2028". It is refused with "IAT 2028 already exists. Edit that journey instead of adding another."
- Add "NEST 2027". It is refused the same way.

## Broadcast Messages — `/messenger`

Eight campaigns go to story students only. No campaign targets all students. These appear only after StoryPeopleSeeder has created the students; otherwise the seeder skips them with a console note. Nothing was sent: the rows are written as the dispatcher would leave them, and no job was queued.

- **IAT 2026 results: 41 of our seniors are going to IISERs** (8 Jul 2026, 6:30 pm)
  - Sent, through App Push and Email, to 59 students: the four 2027 batches plus Rahul Raj; Pranav, a late joiner, is excluded.
  - Analytics: in-app rows mostly read, email sent.
  - One email failed with `missing_email_address`: Devika Rajan, who has no email.
- **Onam holidays: centres closed from 25 to 28 August** (20 Aug)
  - App Push and SMS to 49 students of the three offline batches.
  - Every SMS row failed with `provider_not_configured`.
- **Fee reminder: your installment is overdue** (2 days ago, 10:00 am)
  - App Push and WhatsApp to 5 students: Gautham Krishna, Sneha Mohandas, Kiran Babu, Malavika Unni and Rizwan K.
  - The campaign notifies parents. The WhatsApp rows to the parents' numbers failed (`provider_not_configured`).
- **{{name}}, please be in class by 8:45** (5 days ago): a mentor note from Lakshmi to Gautham Krishna, in-app only. The recipient row's resolved title reads "Gautham, please be in class by 8:45".
- **Hostel curfew changes from 1 December** (28 Nov): campaign status **failed**. It went by WhatsApp only to 7 hostel students, and every row failed.
- **Christmas holiday on 25 December** shows **Scheduled for 20 December 2026 at 9:00 am** in the amber banner, with no recipients yet. If the seeder runs after 20 Dec, it is scheduled 3 days ahead instead.
- **Parent-teacher meeting this Saturday** is a draft, labelled "Created …". It targets 21 students of IAT 2027 Kochi - Morning A.
- **Mock Test 4 moved to Sunday 13 December** is a cancelled campaign for the Calicut batch (16 students).
- Open any sent campaign and choose **Download Recipient List**. The CSV has one row per student and channel, and failed rows show the failure reason.
- In the student app's notification inbox (the `notification/broadcast` student API), a story student such as Aadhya Menon sees the results and Onam messages. Gautham also sees the mentor note.

Safe write actions:
- **Revoke Campaign** on the Christmas campaign or the PTM draft. It becomes cancelled.
- **Retry Failed Recipients** on the Onam, fee or hostel campaign. It re-queues only SMS or WhatsApp rows, which have no provider locally, so they fail again.
- Do not retry the results campaign. Its only failed row is Devika's missing email, which fails again harmlessly, but keep retries away from email rows.

Edge cases to try:
- Revoke an already sent campaign. It is refused with "cannot be cancelled".
- Retry the cancelled Mock Test 4 campaign. It is refused with "A cancelled campaign cannot be retried".
- Never use "All Registered Students" as the audience locally, even for a quick test.

## Forms (`/forms`)

The forms themselves are a fixed catalog in code; the story adds three **form sets** (bottom table "FORMS SET").

- `Hostel Admission Form 2027` → 5 forms in this order: Admission Form, Hostel Registration Form, Residence Terms and Conditions, Digital Privacy Consent, Student Code of Conduct & Undertaking.
- `Day Scholar Admission 2027` → 4 forms: Admission Form, Digital Privacy Consent, Student Code of Conduct & Undertaking, Course Terms and Conditions.
- `IAT 2027 Results Consent` → 1 form: Exam Results Consent.
- The older `Demo Admission Set - Hosteller / Day Scholar` sets (another demo seeder) are still there next to them.
- Submissions and shares for story students come from a later seeder; until then the story sets have no shares.

Safe to change: any of the three story sets (rename, add/remove forms, delete). Sharing a set really sends WhatsApp/email to the chosen students: share only with story students (mobiles 71000000xx), never "all".

### Edge cases to try
- Create a set named `hostel admission form 2027` (different case) → refused, name already taken.
- Edit `IAT 2027 Results Consent` and remove its only form → should be refused (a set needs at least one form).

## Surveys (`/survey-dashboard`)

Six story surveys (definitions only; responses come from a later seeder, so Responses shows 0 until then):

- `Mid-term course feedback - IAT & NEST 2027` → Live, Anonymous **Yes**, closes 10 days after seeding at 11:59 pm, target the four 2027 batches (IAT 2027 Kochi - Morning A, NEST 2027 Kochi - Evening B, IAT 2027 Calicut - Regular, IAT 2027 Online - Weekend). Open it: 7 questions (3 star ratings, 2 multiple choice, 2 free text).
- `Parent-teacher meeting slot booking - <second Saturday from seeding>` (e.g. "Saturday 12 December 2026") → Live, closes two days before the meeting, target the three offline batches; 8 time slots, attend mode (Kochi / Calicut / Google Meet), who attends, topics.
- `Hostel admission 2027 - interest and room preference` → Live, All Enrolled Students, "Open ended" (no closing date).
- `Orientation week feedback - June 2026` → status **Closed** (closed 20 Jun 2026), Anonymous Yes, three offline batches.
- `Library timings preference` → **Paused**, All Enrolled Students, closes 20 days after seeding.
- `Onam celebration volunteer sign-up` → **Recalled** (closing date 22 Aug 2026).
- Status filter: "Closed" → Orientation week (plus older QA rows); "Paused" → Library timings; "Recalled" → Onam (plus QA rows).
- Search `Parent-teacher` → the slot booking survey only.

Safe to change: Pause / resume the Mid-term and PTM surveys; recall the Library one (recall is final: it cannot be made live again).

### Edge cases to try
- Try to make `Onam celebration volunteer sign-up` live again → refused (a recalled survey stays recalled).
- If StoryPeopleSeeder had not run before this seeder, batch-targeted surveys show "0 Batches"; running the tools seeder again after people adds the batches.
- Create a survey with a MULTI question having one option, or with duplicate options → refused.

## Feedbacks (`/feedback-summary`)

Nothing seeded here by the tools area: every feedback row is a student's rating of a course chapter, live class or quiz (`feedbacks`, rolled up into `feedbacks_consolidated` by the feedback job), so it needs story students and course content; a later seeder writes it.

## Digital Signage (`/digital-signage`)

Story rows sit on the branches **Crispr Kochi Centre** and **Crispr Calicut Centre** only.

**Screens tab**
- Filter branch `Crispr Kochi Centre` → two screens: `Kochi Reception TV` (code `STYKOC1`, landscape, placement Reception, default loop "Centre Welcome - Kochi & Calicut") and `Kochi Study Hall TV` (`STYKOC2`, portrait, placement "First floor study hall", no default loop). Both never paired, offline.
- Filter `Crispr Calicut Centre` → `Calicut Reception TV` (`STYCLT1`, landscape, default loop the welcome loop).
- Pairing codes: STYKOC1 / STYKOC2 → `4826`, STYCLT1 → `7391`. Pair a TV at `/player` with these (pairing signs out a previously paired player).

**Loops tab**
- `Centre Welcome - Kochi & Calicut` (published, all day, both centres): Simple Text "Welcome to Crispr Learning", Class Schedule "Today's timetable", Attendance "Today's attendance", Countdown "IAT 2027" (to 6 June 2027, expected date), Live Class Board. The timetable/attendance/live slides fill from the centre's own schedules, punches and live classes (other story seeders); empty states are expected if those have not run.
- `Toppers - November Monthly Test` (published, 13:00–20:00, both centres): Topper Hall of Fame with Aadhya Menon, Afra Nizar, Adithyan S (1st) and Vaishnavi Anil (2nd); a second hall of fame "Our 2026 results" (Alan Thomas – IISER Pune, Bhagya Lakshmi – NISER, Sana Fathima – IISER Kolkata, Gokul Das – IISER TVM); a "Well done!" text slide.
- `Fee Due Reminder - December Installment` (published, date range yesterday → 6 days from the seeding day): text says the installment is due on that day.
- `Christmas Holiday Notice` → draft (not published), 18–25 Dec 2026.

**Alerts tab**
- `Heavy rain: classes end at 1 pm today` (warning, both centres) → **Ended** (ran 6 days before seeding, 11:30–15:30).
- `Mock test moved to Hall B` (info, Kochi only) → **Scheduled** for two days after seeding at 08:00 IST.
- `Fire drill in progress` (critical, Calicut) → **Stopped** (sent and dismissed 15 days ago).
- `Power shutdown on Saturday afternoon` (warning, both) → **Not sent**.

**Edge cases to try**
- Create a screen with code `STYKOC1` → refused (code taken). Try pairing code `12` → refused (4–8 letters/digits).
- Broadcast `Power shutdown…` → turns "On screens"; dismiss it again afterwards (safe: story alert).
- Edit the scheduled alert's start to the past → it shows "On screens"; set an end before the start → should be refused.
- Duplicate `Toppers - November Monthly Test`, then delete the copy (safe).
- Publish the Christmas draft and check it is listed for both branches; unpublish again.

**Safe to change:** every row above (reset removes story screens, loops, alerts and anything attached to the STY screens). Do not touch the "Demo …" / non-story loops: they belong to other demo seeders.

## Assets (`/assets`)

Filter by location `Crispr Kochi Centre` (7 assets) or `Crispr Calicut Centre` (7 assets). Money is shown in rupees from paise.
- `Epson EB-X51 Projector - Classroom 1` (Kochi): ₹41,500 + GST ₹7,470 = ₹48,970, bought 26 May 2026, 15 %/yr, Card.
- `BenQ RM6504 65" Interactive Smart Board - Classroom 1` (Kochi): ₹1,91,160 total, bought 350 days before seeding → its one-year warranty ends in about two weeks (the register has no warranty field; check the purchase date).
- `Lenovo ThinkPad E14 Gen 5 - Biology faculty` (Kochi): **Inactive**; history shows "Asset added" then "Marked inactive" 9 days ago (sent for repair).
- `HP LaserJet 1020 Printer - Front office` (Kochi): **Inactive**, current value ₹0 (disposed); history: added, "Edited Current value", "Marked inactive" on 15 Oct 2026.
- Lab equipment: `Labomed Vision 2000 Compound Microscope (x6)` (Kochi), `Physics Lab Kit: Vernier Calipers and Screw Gauges (x10)` and `Shimadzu Digital Analytical Balance (0.001 g) - Chemistry lab` (Calicut, Cheque).
- Calicut also has `ViewSonic IFP6550 65" Smart Board - Hall A`, `Epson EB-E01 Projector - Hall A`, `Dell OptiPlex 3000 Desktop - Front office`, `Luminous Zelio 2 kVA Inverter with batteries` (no vendor GSTIN), `Classroom Bench and Desk Set (x20) - Hall A` (no brand/serial).
- Search `Daikin` → Kochi AC bought Apr 2025: depreciated value lower than the invoice (12 %/yr over ~1.7 years).

**Edge cases to try**
- Search `x6` / `(x20)` (brackets and digits in names); search a serial `PF4KZ81Q`.
- Mark the ThinkPad active again ("back from repair") → history adds "Marked active". Safe.
- Set the HP printer's current value back to blank → value returns to the depreciation figure.
- Inventory report / CSV export filtered by a story centre: inactive items' treatment in totals.
- Upload an image or invoice only if you remove it afterwards (uploads go to the Bunny test zone).

**Safe to change:** all 14 story assets (reset removes every asset created by the story seeder with its history).

## Library (`/library`)

Libraries: `Crispr Kochi Centre Library` (3 books, 14 days, 1 extension of 7 days, not blocked when overdue; batches IAT 2027 Kochi - Morning A and NEST 2027 Kochi - Evening B) and `Crispr Calicut Centre Library` (2 books, 10 days, 1 extension of 5 days, **blocks issuing when overdue**; batch IAT 2027 Calicut - Regular).

**Catalog**
- Kochi, 9 titles / 36 copies: NCERT Physics Part I Class XI (`KOC-PHY-01`, 6), H. C. Verma Vol. 1 (`KOC-PHY-02`, 5) and Vol. 2 (`KOC-PHY-03`, 4), Atkins' Physical Chemistry 11e (`KOC-CHE-01`, 2), NCERT Biology Class XII (`KOC-BIO-01`, 6), Campbell Biology 11e (`KOC-BIO-02`, 3), MTG Objective NCERT at your Fingertips: Biology (`KOC-BIO-03`, 4), R. D. Sharma Class XI (`KOC-MAT-01`, 3), Arihant NEST Solved Papers (`KOC-QB-01`, 3, no category).
- Calicut, 8 titles / 31 copies: NCERT Chemistry Part I (`CLT-CHE-01`, 6), Morrison & Boyd Organic Chemistry (`CLT-CHE-02`, 2), MTG Fingertips Chemistry (`CLT-CHE-03`, 4), H. C. Verma Vol. 1 (`CLT-PHY-01`, 4), NCERT Mathematics Part I Class XII (`CLT-MAT-01`, 5), S. K. Goyal Algebra (`CLT-MAT-02`, 3), Campbell Biology (`CLT-BIO-01`, 2), IAT and NEST Previous Years' Papers (compiled) (`CLT-QB-01`, 5, no category, apostrophe in title).
- Copy `KOC-BIO-02-C3` is **damaged** ("Spine broken…"), `CLT-QB-01-C5` is **missed** ("Not found at the November stock check"); all other copies available. Copy codes are `<prefix>-C<n>`.
- Search `Verma` → two titles in two libraries; search `978-0-13-409341-3` (ISBN) → Campbell in both.

**Edge cases to try**
- Add a title with prefix `KOC-PHY-02` → refused (code already used).
- Link batch `IAT 2027 Kochi - Morning A` to the Calicut library → refused (already linked to Kochi).
- Mark `CLT-QB-01-C5` found (available) and back to missed.
- Issue `KOC-BIO-02-C3` (damaged) → should not be offered/should be refused.
- Loans, overdue and fines come from the student-history seeders; before they run, Overdue and Loans are empty.

**Safe to change:** the two story libraries and everything in them (reset removes the libraries with all titles, copies, loans, extensions, charges and batch links recorded in them).
