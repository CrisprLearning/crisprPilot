# People: demo scenarios (2026-27 story)

Seeded by `StoryPeopleSeeder` in crispr-api (`database/seeders/Story/`). Remove with `StoryPeopleResetSeeder`.

```
php artisan db:seed --class="Database\Seeders\Story\StoryPeopleSeeder"
php artisan db:seed --class="Database\Seeders\Story\StoryPeopleResetSeeder"
```

Who is who: student IDs are `STORY-001` to `STORY-066` (no 060). Student mobiles are `71000000NN`, parent mobiles `71000010NN`, staff mobiles `71000020NN`, lead mobiles `71000030NN`. Emails end in `@story.crispr.test`. Course access, fees, attendance, tests and hostel rows come from the other Story seeders. On this page alone those show as empty or zero.

## Batch Management (`/batch`)

- Search `2027 K` → **IAT 2027 Kochi - Morning A** shows 21 / 24 students, class teacher Lakshmi Narayanan, Mon–Sat 8:30 am – 1:00 pm, punch in by 8:45 am. **NEST 2027 Kochi - Evening B** shows 12 / 12 and **Full**, Mon–Fri 4:00 – 7:30 pm.
- Search `Calicut` → **IAT 2027 Calicut - Regular**: 16 / 20, class teacher Shabna Rahman, location Crispr Calicut Centre.
- Search `Online` → **IAT 2027 Online - Weekend**: Online, 11 / 40, class teacher Arjun Varma, Sat–Sun 10:00 am – 1:00 pm.
- **IAT 2026 Kochi - Concluded** appears only under the Archived status filter: 6 students, class teacher Thomas Mathai (an inactive mentor).

## Batch detail (`/batch-detail`, open a batch from the list)

- Kochi Morning A → Students tab: **Pranav Unnikrishnan** added on **5 Oct 2026** (joined late). **Sanjay Gopinath** added on **1 Sept 2026** (transferred). Everyone else was added on 8 Jun 2026. **Bilal Ahmed** is not listed because he withdrew on 20 Nov 2026.
- Kochi Morning A → Activity: **Removed Bilal Ahmed** on Friday 20 November 2026.
- Calicut Regular → Activity: **Removed Sanjay Gopinath** on 1 September 2026. He was added on 8 June.
- Online Weekend → Students: **Diya Mathew** (also in NEST Evening B) and **Rahul Raj** (alumnus of the 2026 batch, now repeating).
- NEST Evening B → **Add Student** is refused because the batch is full.
- Timings tab of an offline batch: class days and cutoff as above, "applies from" the batch start date.

## Students (`/candidate-profile`) and Student Detail

- Search `STORY-` (the exact key) or a name. 65 story students in all.
- `Tharun Shibu` → status **Blocked**. Under the Inactive filter he is the only blocked story student.
- `Mariam D'Souza` → search works with the apostrophe.
- `Anjali Sasidharan Pillai Kunjukrishnan` → a very long name. Check that it truncates cleanly in the table and in the batch list.
- `Devika Rajan` → no email, no school, no place and no admission form. This is the incomplete profile.
- Open **Sanjay Gopinath** → Mentor tab: current mentor **Lakshmi Narayanan** since 1 Sept 2026. Previous mentor **Shabna Rahman**, from 8 Jun to 1 Sept 2026.
- Open **Karthik Ramesh** → Mentor tab: **Joseph Kuriakose** (Physics) since 12 Oct 2026. Before that, **Lakshmi Narayanan**.
- Open **Rahul Raj** → mentor **Arjun Varma**. Earlier mentor **Thomas Mathai** (inactive), whose mapping ended on 10 May 2026.
- Open **Alan Thomas** → About: "IAT 2026 rank 312. Joined the BS-MS programme at IISER Pune…".
- Profile fields: school, board, class (Class 12 Going; Rahul Raj is a Repeater), place and parents' names are filled in for 64 students.
- Known gap: the **Address** on Student Detail is always "—". The page reads an `address` column that `registered_candidates` does not have. The address is stored on the student's admission form, and only the iCard generator reads it.

## Student 360 (`/student-360?id=STORY-006`)

- **Joel Varghese** → Parents: **Varghese Kurian** (Father, +971, primary contact) and **Annie Varghese** (Mother).
- `STORY-001` Aadhya Menon → two parents: Suresh Menon (primary contact) and Lekha Menon.
- Performance, attendance and courses stay empty until the other Story seeders run.

## Parent Profiles (`/parent-profiles`)

- Search parent `Suresh Menon` → **2 students**: Aadhya Menon (IAT Kochi Morning A) and Ishaan Menon (NEST Evening B). He is the primary contact for both: a cousin and a guardian sharing one account.
- Search `Ramesh Chandran` → the twins, Kavya and Karthik Ramesh.
- Search `Thomas Joseph` → Alan Thomas (alumnus) and Riya Thomas (current student): an alumnus' sibling.
- Search `Varghese` → **Varghese Kurian +971 501234567**, last login today (Gulf number with its country code). **Annie Varghese** has never signed in. Varghese Thomas is a different family.
- Search `Antony Joseph` → **+966 551234567** (Saudi number).
- Search `Thomas J` → no linked students. His history shows Riya Thomas **unlinked on 2 Jul 2026**: a duplicate account that support cleaned up.
- Filter **Any number of students → None** and search `Suresh Kumar` → a parent account with no student (the father of the lead Chandni Suresh).
- Filter **Primary or not → Not primary** → Lekha Menon, Annie Varghese and Bindu Suresh.
- `Rose Mary` → the only parent of Jiya Rose (single parent).

## Mentor Profiles (`/mentor-profiles`)

- Search `Lakshmi` → IISER Pune, graduated 2019, a brief about the morning batch. **View Mentees** shows her Kochi Morning A students.
- Switch to inactive mentors → **Thomas Mathai** (left in October 2026). Assigning a student to him is refused.
- Five story mentors: Lakshmi Narayanan (Biology), Joseph Kuriakose (Physics), Shabna Rahman (Chemistry), Arjun Varma (Mathematics) and Thomas Mathai.

## Instructor Portfolio (`/instructor-portfolio`)

- Dr. Deepa Menon (Biology, 14 yrs), Rahul Krishnan (Physics, 9), Fathima Beevi (Chemistry, 11), Vinod Pillai (Mathematics, 16).
- **Prof. Anand Subramaniam (Guest)**: guest lectures only. Tests a name with a title and a bracket.
- No bank accounts are seeded.

## Leads Management (`/leads-management`)

- 12 story leads, mobiles `71000030NN`. Associates are **Nisha Thomas** (Kochi) and **Hari Shankar** (Calicut).
- Follow-up **Overdue** → **Bincy Paul** (callback was due 3 days ago) and **Laila Noor** (due yesterday). Laila's timeline has three "no answer" notes.
- Follow-up **Today** → Aswin Raj (new, from Instagram), Ilham Basheer (YouTube comment at 11:40 pm, **no email**) and Krishnapriya R (alumni referral; asks about scholarships).
- Follow-up **Tomorrow** → **Elsa Maria**. Her Pay & Join invite expires tomorrow. Her timeline starts with her WhatsApp bot message.
- **Farhan Siddique** → Lost. Reason on the timeline: joined a competitor's programme.
- **Hrithik Menon** → Lost as a **duplicate**. The note says the family is already with us (Gautham Krishna, STORY-004).
- **Gayathri Devi** → Converted (on page 2 or later: about 70 days old).
- **Jithin Sabu** → timeline shows him **reassigned from Nisha Thomas to Hari Shankar**.
- Admission column: Elsa "Invited to pay", Bincy "Shortlisted", Farhan "Rejected", and Chandni, Dilshad, Jithin and Krishnapriya "Interested".

## Admission Workflow (`/admission-workflow`)

- Pick the course **STY-ADM-IAT28-KOC - IAT 2028 Kochi - Two Year Classroom Programme** (₹95,000; interview screening; invites valid for 7 days).
- **Interest Pool (5)**: Chandni Suresh and Dilshad Ali were emailed the interview invite and their result is pending. Jithin Sabu has a **Pass**. Krishnapriya R has not been emailed yet. Farhan Siddique is **Rejected** with a reason.
- **Shortlist Pool (2)**: Bincy Paul is shortlisted but not invited. **Elsa Maria** is invited, and her invite **expires tomorrow** at 4:30 pm.
- **Selection Pool**: empty. Nobody has paid. The orders are not part of this area.
- Timeline of Elsa Maria → added, Interview Invite email, moved to Shortlist, Pay & Join Invite email.

## Login Attempts (`/login-attempts`)

- Search `71000` → about 15 story rows.
- **Kiran Babu** → **Blocked: too many attempts**, 3 of 3 passcodes, 3 wrong guesses. This lockout clears 15 minutes after the seeder ran. Later it shows as an expired attempt.
- **Tharun Shibu** → **Blocked by staff** (since 6 Nov 2026). Unblock and block him again to try it.
- **Yadu Krishnan** → **Reset**: support cleared his attempts 4 days ago.
- **Cyril Antony** → an expired passcode, requested at 5:32 am IST (3 am in Dammam).
- `7100003001` → a number with **no account** (Aswin Raj, a lead).
- **Ivan Philip** → last signed in 47 days ago (the student who dropped off).
- Parents: **Varghese Kurian +971** (signed in today), **Antony Joseph +966** (expired, 3 wrong guesses), and Suresh Menon, Ramesh Chandran, Thomas Joseph and Babu Raj (signed in).

## Locations (`/locations`)

- **Crispr Kochi Centre** (Institute, Edappally, contact 7100002001, device `BIO-STY-KOC-01`). Venues: Hall A (60), Classroom 2 (30), Chemistry Lab, Recording Studio, Mentor Cabin 1.
- **Crispr Calicut Centre** (Mavoor Road, 7100002002, `BIO-STY-CLT-01`). Venues: Hall 1, Classroom B (25), Physics Lab.

## iCard Generator (`/icard-generator`)

- Pick the batch **IAT 2027 Kochi - Morning A** → 21 cards, each with the address, date of birth and parent's number from the admission form. **Joel Varghese** shows `+971 501234567`. **Devika Rajan** has no address (no admission form).
- Look for long-name truncation on **Anjali Sasidharan Pillai Kunjukrishnan**.
- Print history: the batch's cards were printed on 10 Jun 2026 by Ammu Prasad. Sanjay Gopinath's card was printed on 2 Sept and Pranav's on 6 Oct, both as "Individual".

## Alumni (`/alumni`)

- Ranks are recorded: Alan Thomas (IAT 2026, rank 312), Bhagya Lakshmi (NEST 2026, rank 88), Gokul Das (IAT 2026, rank 640) and Sana Fathima (IAT 2026, rank 455).
- The page lists a student as an alumnus when a paid course of theirs is over (its end date passed, or their batch concluded or was archived) and they are not studying now. The 2026 batch's alumni appear there (Alan Thomas, Bhagya Lakshmi, Gokul Das, Merin Jose, Sana Fathima); Rahul Raj does not, as he is in the running online batch. A student whose access was revoked mid-course (Rizwan K, Bilal Ahmed) is not listed.
- There is no testimonial store in the app. Alan Thomas's testimonial is not seeded.

## Signing in as a mentor (limited view)

- Mentor accounts (MENTOR role, linked to their profiles) exist for Lakshmi, Joseph, Shabna and Arjun. Thomas Mathai's account is disabled. None can sign in with a password.
- To see Lakshmi's limited view, issue a token as the README describes, with `key` = her `registered_users.id` and `id` = her seq. She sees only the 21 current students of Kochi Morning A, not Bilal Ahmed, who left.

## Edge cases to try

- Add a student to **NEST 2027 Kochi - Evening B** → refused because the batch is full.
- Assign **Thomas Mathai** as anyone's mentor → refused because the mentor is inactive.
- Add **Tharun Shibu** (blocked) to any batch → refused because he is not an active student.
- Create a parent with mobile `7100001001` → refused: "already exists: Suresh Menon". Offer to link him instead.
- Create a parent with country code +971 and an 8-digit number → refused (+971 needs 9 digits).
- Search students for `D'Souza`, and parents for `501234567`.
- Add a new lead with mobile `7100003008` → allowed. Leads are not de-duplicated by phone.

## Safe write actions on story rows

- Change mentors, link and unlink parents, make a parent primary, block or unblock logins, add follow-ups, move admissions between pools, and edit venues. Run `StoryPeopleResetSeeder` then `StoryPeopleSeeder` to put everything back (ids change).
- Do not send admission emails or the Pay & Join invite to story leads unless the mail sink is running. The `@story.crispr.test` addresses do not exist, but sends go out through ZeptoMail.
