# Support, feedback and the parent side: demo scenarios (2026-27 story)

Seeded by `StorySupportSeeder` in crispr-api (`database/seeders/Story/`). Remove it with `StorySupportResetSeeder` (run that before `StoryPeopleResetSeeder`).

```
php artisan db:seed --class="Database\Seeders\Story\StorySupportSeeder"
php artisan db:seed --class="Database\Seeders\Story\StorySupportResetSeeder"
```

It needs `StoryPeopleSeeder` (students, parents, Ammu's account). For the feedback it also needs `StoryAcademicsSeeder` (courses, quizzes). Anything missing is skipped with a warning, so you can run it again later to fill the gaps.

Dates are relative to the day it runs ("3 days ago"). Nothing is sent: WhatsApp replies, broadcasts and bot messages are rows only.

Support associates: **Ammu Prasad** (from the people seeder) and **Sreekutty Mohan** (added here, `sreekutty.mohan@story.crispr.test`). Neither can sign in.

## Support → Inbox (`/support`)

The story's WhatsApp numbers are parent mobiles `9171000010NN`, Joel's father's UAE number `971501234567`, the lead Jithin `917100003010` and the alumna Merin `917100000064`.

- Top of the list: **Jithin**, from today, unassigned, unread. He asks about the boys' hostel fee at Kochi, food and the caution deposit. This is a lead (Jithin Sabu on the Leads page). Try: assign it to Ammu, reply with the fee, then **Send as resolution**.
- **Varghese Kurian (971501234567)**: Joel's NRI father. In Progress, Purchase, Ammu, unread. He wants a fee receipt showing the AED equivalent and GSTIN for his employer's education allowance. Ammu replied on day 1. An internal note says accounts will issue a covering letter. His last message (about a day ago) is still waiting: "before 10 December … hostel deposit separately".
- **Mohandas (917100001015)**: Sneha's father, a long thread (18 messages). In Progress, Other, Sreekutty. Look for:
  - a `[image]` (doctor's note) and a `[document]` (fitness certificate) from him;
  - an internal note shown inside the conversation (yellow note card) after the fitness certificate;
  - his last two messages ("Monday morning directly to class is ok?", then "Please reply"), where the second shows as **queued**.
- **Shibu George (917100001016)**: Tharun's father. The thread is **blocked**: the banner reads "Blocked currently" with an **UNBLOCK** button. The ticket is Resolved (Complaint). He turned abusive after Ammu explained why Tharun's account was blocked; the note says "Do not unmute without the centre head's go-ahead". UNBLOCK needs `supportChat.unblock`, so only a super admin can use it. Check that a Support or Admin login sees no working Unblock.
- **Babu Raj (917100001029)**: Kiran's father. Complaint, escalated: tag **Escalation**, Ammu, 10 days old and still open. Ammu's last reply shows **delivery failed** ("131047 Re-engagement message": sent more than 24 h after his last message). An in-thread note says she called him instead. Try **Retry** on that reply. WhatsApp is not configured locally, so it fails again and nothing is sent.
- **Unni Krishnan (917100001043)**: Malavika's father, the **re-opened** ticket. The thread shows:
  - Ammu's resolution, then "Ticket … marked Resolved by Ammu Prasad";
  - the father writing again 6 days ago, and the bot's menu reply;
  - "Status changed to In Progress by Ammu Prasad";
  - "Reassigned to Sreekutty Mohan by Ammu Prasad".

  The ticket is In Progress with no resolved date. The latest note is about a late fee.
- **Sreeja (917100001004)**: Gautham's mother, writing in **Malayalam**. Ammu answered in Malayalam and English as the resolution, about 5 hours later. Use it to check that Malayalam renders in the list preview, the thread and the reports CSV.
- **Ramesh Chandran (917100001007)**: the twins' father, a full bot conversation: Hi → menu → "1" (courses) → a free question → bot fallback menu → "5" → human mode → ticket. Ammu resolved it in 1.5 h: NEST Evening B is 4:00–7:30 pm and full, so Kavya is on the waiting list. His "Ok thank you" got the bot menu again.
- Older resolved threads: **Kunhalavi** (Rizwan's father: access frozen for fees, 28 h), **Ravindran K** (Anurag's father: absence SMS complaint, **96 h, late**), **Merin Jose** (alumna: certificate, 3 h).
- Filter **Assignee → Sreekutty Mohan** shows Mohandas, Unni Krishnan and Ravindran K. **Unassigned** shows Jithin (plus older non-story rows).
- **Show Pending Only** shows Jithin, Varghese Kurian and Mohandas from the story. Their last message is the parent's and no resolved ticket covers it.
- Search `Varghese`, `Kasaragod` (words inside a message) or `9171000010` (part of a number).

## Support → Open Tickets

There are 18 story tickets: 11 WhatsApp and 7 from the app. App tickets come from story students' accounts.

| Ticket (search) | Source | Status | Assignee | What to see |
|---|---|---|---|---|
| `Hanna Fathima` | App | Draft | — | Raised today. The quiz shows 0 marks. Waiting for support. |
| `Ebin Jose` | App | In Progress | Ammu | The student wrote last ("uploaded the mark sheet and Aadhaar on Monday"), so it's waiting on support. |
| `Cyril Antony` | App | In Progress | Ammu | Support wrote last (asked which subjects clash with school in Riyadh), so it's **waiting on the student**. |
| `Anonymous` (Feedback) | App | Draft | — | Anonymous. There's no name or mobile. It complains the evening doubt session is cut short. The owner is a NEST Evening B student, but the console must not show who. |
| `Vishnu Narayanan` | App | Resolved | Sreekutty | OMR roll number shaded 84 instead of 48. His last message is "Rating 5 stars for the quick help". The app has no ticket rating, so the rating is only in the text. Resolved in 29 h. |
| `Yadu Krishnan` | App | Resolved | Ammu | Missed Mock Test 2; no re-test. Resolved in 4 h. |
| `Hridya Suresh` | App | Resolved | Sreekutty | Leaving the hostel from January. Answered and resolved **80 h** later (late), with a note in between. |

- Open an app ticket. The thread is the app conversation, not WhatsApp. Student messages have no punctuation, because the app only allows letters, digits and spaces.
- Try replying to **Hanna's** draft. It should move to In Progress.
- **Cyril** cannot get a second open ticket from the app while this one is open.
- Sort by **Last message** and by **Ticket code**. Filter by tag **Escalation** to get Babu Raj, and by **Purchase** to get Varghese Kurian, Unni Krishnan and Kunhalavi.

## Support → Reports

- From **50 days ago to today**: the story adds 18 tickets across WhatsApp and App, and the tags Other, Purchase, Complaint, Escalation, Technical Issue, Feedback and None.
- Resolution times range from 1.5 h (Ramesh Chandran) and 2.8 h (Shibu George, resolved by a note) to 80 h (Hridya) and 96 h (Ravindran K).
- **Assignee = Sreekutty Mohan**, from 1 Oct to today: 5 tickets, 3 resolved, average about 68 h.
- The Resolution column shows:
  - Shibu George: the note "Parent became abusive…" (no reply resolved it);
  - Vishnu: Sreekutty's last app message;
  - WhatsApp tickets: the resolution reply.
- Export the CSV. Check that the Malayalam row and the apostrophes ("Kiran's", "doctor's") come out intact.

## WhatsApp Bot → Logs (Tools → WhatsApp Bot)

- Filter mobile `9171000010`. You see the parents' messages (in), bot replies (out, kind bot) and support replies (out, kind **human**).
- Babu Raj's last human reply is **failed** with "131047 Re-engagement message".
- `[image]` and `[document]` rows from Mohandas have type *other*.
- Filter mobile `917100003010` (Jithin): Hi → menu → 5 → switched → his question → the "Thank you for your query! 🙏 …" acknowledgement. The acknowledgement appears only in the log, not in the inbox thread, the same way the bot does it.

## Feedback Summary (`/feedback-summary`)

Story items appear in the cards and in the list. Titles name the teacher.

| Item | Average | Ratings | Notes |
|---|---|---|---|
| Cell: The Unit of Life by Dr. Deepa Menon (IAT Classroom) | 4.70 | 10 | Glowing comments; two anonymous. |
| Chemical Bonding by Fathima Beevi (IAT Classroom) | 4.33 | 6 | |
| Daily Concept Check: Cell - The Unit of Life (Quiz) | 4.25 | 4 | "Question 6 had two correct options I think." |
| Daily Concept Check: Units and Measurement (Quiz) | 4.00 | 5 | Yadu: "Timer is too short". |
| Trigonometric Functions by Vinod Pillai (IAT Classroom) | 3.57 | 7 | Anonymous 2★: "The audio in lecture 1 is very low…" |
| Laws of Motion by Rahul Krishnan (IAT Classroom) | 3.00 | 9 | Karthik Ramesh 2★: "could not follow the free-body diagrams". Two anonymous 2★ complaints about pace. |
| Units and Measurement by Rahul Krishnan (NEST Evening) | 2.67 | 6 | Anonymous **1★**: "Doubts are never taken in the evening batch…" (the same complaint as Kiran's father's ticket). |

- Filter type **Quiz** to see only the two concept checks.
- Search comments `fast` to see the Laws of Motion pace complaints.
- Anonymous rows show **Anonymous** with no email. Searching by the student's name must **not** find them: try `Kiran Babu` and expect nothing, then `Karthik` and expect his named 2★.
- Sort by rating ascending. The NEST Units and Measurement item comes first among the story items.

## Messenger (`/messenger`)

- **Mock Test 5 on Sunday: reach the centre by 9:00 am**: Completed, 4 days ago, channels In-app and WhatsApp. It went to the 33 current students of Kochi Morning A and NEST Evening B (Bilal is excluded because he withdrew). The WhatsApp messages went to the parents.
  - Analytics: in-app 22 read and 11 sent; WhatsApp 24 read, 6 delivered and **3 failed**.
  - The failures are Joel's father (UAE number, "131026 Message undeliverable"), Tharun's father ("131026 Message undeliverable") and Kiran's father ("131049 Meta chose not to deliver").
  - **Retry failed recipients** tries WhatsApp again. Locally that fails again with "provider not configured" and nothing is sent.
- The holiday notice, fee reminder and other story broadcasts come from the tools seeder (see `tools.md`).

## Parent app (herosPortal, `/api/parent/*`) and Student View → Reports

Contacts (class teachers), profile and parent links come from the people seeder. Attendance, fees and hostel come from their own seeders. This seeder adds **progress reports**. Every file is the same public sample PDF, because there is no report generator.

| Parent | Child(ren) | Reports |
|---|---|---|
| Varghese Kurian (UAE) | Joel | June – August 2026; September – November 2026 |
| Ramesh Chandran | Kavya, Karthik (twins) | Both reports for each child |
| Suresh Menon (guardian account) | Aadhya (Kochi IAT), Ishaan (NEST) | Aadhya: both. Ishaan: June – August only (NEST is not in the Sep – Nov round). |
| Thomas Joseph | Riya, Alan (alumnus) | Riya: both. Alan: **Final Progress Report : IAT 2026**. |
| Unnikrishnan M | Pranav (joined 5 Oct) | **Only** September – November 2026 (he was not there in June – August). |
| Ahmed Kutty | Bilal (withdrew) | June – August only. |
| Any online-batch parent (e.g. Nitin Mehta) | | June – August only. |

- Console check: Student Detail → parent view / `people/student-view/progress-reports?candidateId=…`. Reports are newest first, and **issuedOn is empty** because the table has no issue date.
- Contacts: e.g. Joel → class teacher **Lakshmi Narayanan** (Kochi Morning A), then the institute contacts.
- The Support inbox holds what the parents themselves sent on WhatsApp: Joel's, Kiran's, Gautham's, Tharun's, Malavika's, Sneha's, the twins', Anurag's and Rizwan's parents. The parent app has no screen for these.

## Edge cases to try

- **Raise a second ticket** on Varghese Kurian's thread from the inbox. It's refused ("Thread already has an open ticket"). On Ramesh Chandran's thread (resolved) it's allowed.
- **Re-open** Vishnu's resolved app ticket. Then try re-opening Ebin's, which is already open. Re-open **Yadu's** while Yadu has no other open ticket; that should work.
- **Send as resolution** on Shibu George's thread. It's refused because the ticket is already resolved. Reply on a blocked thread and check whether the console lets you.
- **Unblock** Shibu George as super admin. Afterwards the thread banner goes, and the latest message carries `blockedThread 0`. Block it again to restore the story.
- **Reassign** Babu Raj's ticket from Ammu to Sreekutty. A "Reassigned to … by …" line appears in the thread.
- Reports with **from after to** are refused. A single day (today) shows only Jithin and Hanna among the story tickets.
- Long text: Varghese Kurian's first message is longer than 120 characters, so the ticket title ends in "…".
- Safe to change: any story ticket or thread. Run the reset and the seeder again to restore them. The reset also removes replies, notes and tickets you added on the story numbers or for story students.

## Not covered (no place to store it)

- **Ticket ratings**: support tickets have no rating column. Vishnu's "5 stars" is in his message text only.
- **Saved lists / audiences** ("Fee defaulters Dec 2026", "Hostel students Kochi", "Weak in Physics"): the SavedList module is the student's bookmarked course parts (focus/skip), not messaging audiences. Messenger has no saved-audience store, so nothing was written.
- **Parent notices**: the parent API has no notices or announcements endpoint. Broadcasts with "notify parents" reach parents only by WhatsApp.
- **Live class feedback**: there are no story live classes yet, so only course and quiz feedback is seeded.
