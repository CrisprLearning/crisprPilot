# Academics and Catalog: demo scenarios (2026-27 story)

Seeded by `StoryAcademicsSeeder` (content) and then `StoryCatalogSeeder` (what is sold) in crispr-api (`database/seeders/Story/`). Remove with `StoryCatalogResetSeeder` first, then `StoryAcademicsResetSeeder`.

```
php artisan db:seed --class="Database\Seeders\Story\StoryAcademicsSeeder"
php artisan db:seed --class="Database\Seeders\Story\StoryCatalogSeeder"
php artisan db:seed --class="Database\Seeders\Story\StoryCatalogResetSeeder"
php artisan db:seed --class="Database\Seeders\Story\StoryAcademicsResetSeeder"
```

How to find story rows: catalog codes start with `STY`, exam / series / quiz / course display keys start with `story-`, quiz unique IDs start with `STY`, recap codes are `SKU7MQ`, `SKN4RV`, `SCE8LT`, `SMC3PW`, `STR6GH`, `SGN2XB`. This is content only: attempts, enrollments and orders come from other story seeders, so on this data alone attempt counts are 0. "Upcoming" dates below are counted from the day the seeder ran (written here for a run on 4 Dec 2026).

## Catalog (`/catalog`)

- Search `STY27` → 15 items. Search `STY` also shows `STY-PYQ-FREE`, `STY26-CRASH` and other story areas' items (for example `STY-ADM-…` from admissions).
- **IAT 2027 Complete Classroom Program** (`STY27-IATC`, Course): ₹1,35,000.00 → ₹1,18,000.00, 12% off, GST 18%. Edit → payment plans: "One-time payment" and "Three installments" (₹40,000 at admission, ₹40,000 at 60 days and ₹38,000 at 120 days from joining). Access till 31-05-2027.
- **NEST 2027 Evening Program** (`STY27-NESTE`): ₹75,000 → ₹65,000, two-installment plan (₹35,000 + ₹30,000 at 90 days).
- **IAT 2027 Online Weekend Program** (`STY27-IATW`): ₹35,000 → ₹29,999, GST 18% plus Platform Fee 5%.
- **IAT 2027 All-India Test Series** (`STY27-IATTS`, Test Series): ₹4,999 → ₹2,999, GST + Platform Fee; maps to the series "IAT 2027 All-India Test Series".
- **NEST 2027 Mock Test Series** (`STY27-NESTTS`): ₹2,499 → ₹1,499. Note: an older QA item `NEST27T` has the same title; tell them apart by code.
- **IAT Previous Year Papers (Free)** (`STY-PYQ-FREE`): ₹0.00, enrolls automatically, 365 days of access.
- Books: **IAT 2027 Biology and Chemistry Module Set (4 volumes)** ₹3,999, 60 in stock; **IAT 2027 Physics and Mathematics Module Set (4 volumes)** 3 in stock (low); **Biology Lab Record Notebook** ₹220, 150 in stock.
- Merchandise: **Crispr Hoodie 2027 - S / M / L / XL** ₹999 each (12, 20, 15 in stock; **XL Out of stock**); **Crispr IAT 2027 T-shirt - S / M / L** ₹449 (L: 4 in stock).
- Status filter Inactive → **IAT 2026 Final Lap Crash Course** (`STY26-CRASH`).
- Safe to edit: any `STY27-*` item (title, brief, prices, charges, plans). The reset puts nothing back: rerun reset + seed to restore.

## Courses (`/courses-list`), Course Management (`/course-management`), Course View (`/course-view`)

- Courses list → **IAT 2027 Complete Classroom Program** (STY27-IATC), **NEST 2027 Evening Program** (STY27-NESTE), **IAT 2027 Online Weekend Program** (STY27-IATW), all Active, modules Physics, Chemistry, Biology, Mathematics, Exam Strategy.
- Course Management, `?course=STY27-IATC` → Biology (Plus One) → Modify Chapters: **The Living World** "0 parts", Active, no instructor (deliberately empty); **Cell: The Unit of Life** 4 parts, **Dr. Deepa Menon**.
- Physics chapters show **Rahul Krishnan**, Chemistry **Fathima Beevi**, Mathematics **Vinod Pillai** (the cast's instructors; if StoryPeopleSeeder had not run they are the first existing instructor of that subject, and the next seeder run moves them).
- Plus One Physics → **Thermal Properties of Matter** is switched off; Plus Two only **Electric Charges and Fields** and **Current Electricity** are on.
- Course View, `/course-view?bundleId=<id of STY27-IATC>&segment=1&module=4&chapter=80` (Units and Measurement) → 4 parts: video "Units and Measurement - Lecture 1: SI Units and Dimensions" (47:20), a PDF material, recap test "Units and Measurement: Quick Recap" (2:00), quiz "Daily Concept Check: Units and Measurement" (12:00). The video shows "This video is not on the video host": story videos reuse old library entries and the local Bunny test library is empty.
- NEST Evening has 8 chapters with content and many chapters off; Online Weekend has content in 3 chapters only.
- Write actions worth trying on story courses: rename a story course, toggle a chapter, add/remove parts, assign an instructor to "The Living World".

## Syllabus (`/syllabus`)

- Choose **IAT and NEST 2027 Syllabus** (code `STORY-IAT-NEST-2027`), used by 3 courses: Plus One / Plus Two / Exam Strategy; Physics, Chemistry, Biology, Mathematics.
- Edge: rename a chapter here and see it change in Course Management of all three story courses.

## Question Bank (`/question-bank`)

- 242 story questions (ids 3472 to 3713, at the end of the list; display keys `story-qb-phy-NN`, `-chem-`, `-math-`, `-bio-`). Header counts include them: 5 challenged, 19 of the story questions unverified.
- Filter Unverified → story ids such as **3477**, **3503**, **3529** (no answer key yet) and **3490**, **3516** (answer present, just not verified).
- Filter Challenged → **3483**, **3530**, **3577**, **3624**, **3671**; reset the challenge on one.
- Open **3533** (story-qb-phy-62): a Wheatstone bridge drawing; the answer is 8 Ω (B). Open **3532** (phy-61): a velocity-time graph, answer 60 m.
- Open **3713** (bio-59): a very long Hardy-Weinberg passage (tall image), Hard, verified.
- About a third have a solution image (for example 3472).
- Exam questions are images (the bank stores images only), so LaTeX is not used here; see Practice Questions, Recap Tests and Daily Practice for LaTeX.
- Safe to change: verify / unverify, answer, level, chapter of any story question that is not in an exam with attempts.

## Practice Questions (`/practice-questions`)

- Eight story bundles, newest first: **Organic Chemistry: Basic Principles (answer keys pending)** (8 questions, 4 without an answer key, 5 unverified), Biomolecules, Trigonometric Functions, Chemical Bonding and Molecular Structure, Mole Concept and Stoichiometry, Cell: The Unit of Life, Units Dimensions and Errors, Kinematics.
- Tick the "answer keys pending" bundle → "5 of 8 questions not verified. Verify them to continue." Create Quiz from it → the wizard warns about questions with no answer key.
- Story practice questions are typed (text with LaTeX between `$…$`), not images: this page shows "No image is stored for this question", while the quiz wizard shows the text typeset.

## Exams (`/exam-listing`) and the wizard (`/exam-creation-wizard?edit=<id>`)

- Search `AITS` → 7 story exams: **IAT AITS 00 - Diagnostic Test** INACTIVE (withdrawn), **AITS 01–05** ACTIVE (60 questions, 4 sections × 15, 180 min, +4 / −1), **AITS 06 - Grand Mock** DRAFT (Biology and Chemistry only).
- **NEST Mock 01 / 02 - Full Paper**: +3 / −1. **NEST Chapter Test - Chemistry: Mole Concept and Equilibrium**: one section, 16 questions, +1 / 0. **IAT Chapter Test - Biology: Cell, Biomolecules and Cell Cycle**: +4 / 0.
- Edit NEST Mock 01 → the marking scheme shows +3 / −1 selected.
- Edge: AITS 06 can be published only after adding sections; deleting a story exam with no attempts works.

## Test Series (`/test-series-list`)

- **IAT 2027 All-India Test Series** (story-series-iat-aits-2027): 8 exams, 1 free (AITS 01), sold as STY27-IATTS. Edit → AITS 02 solutions "for a limited time" 72 h; AITS 03 solutions between two dates (23 Nov 2026 6 pm to 7 Dec 2026 6 pm); AITS 04 solutions not shown; Physics chapter test retake after 48 h; Biology chapter test retake after 24 h, solutions 48 h. Scheduled: AITS 00 12 Jul, AITS 01 16 Aug, Physics CT 6 Sep, AITS 02 11 Oct, AITS 03 22 Nov, Biology CT +9 days, AITS 04 +16 days, AITS 05 +72 days, each 10:00 am – 6:00 pm.
- **NEST 2027 Mock Test Series** (story-series-nest-mock-2027): NEST Mock 01 free (25 Oct), Chemistry CT (20 Sep, retake any time), NEST Mock 02 (+51 days).
- **IAT Previous Year Papers** (story-series-iat-pyq): two papers, both free, unscheduled, retake any time; sold as STY-PYQ-FREE.

## Quizzes (`/quiz-listing`)

- Search `STY` → 9: **STYDC01–04** Daily Concept Checks with past evening windows (6 Jul, 3 Aug, 14 Sep, 2 Nov 2026, 7–9 pm); **STYDC05** "Motion in a Straight Line" open now (from the evening before the seed day to two days after); **STYDC06** "Chemical Bonding" in 3 days; **STYWK01** "Weekly Revision Quiz: Biomolecules (Kochi Morning A)" on 1 batch (IAT 2027 Kochi - Morning A) in 5 days, 4–5 pm, 4 marks a question; **STYOPEN1** open to all, no window, several attempts; **STYDRF1** DRAFT, on the answer-keys-pending bundle.
- Edge: publishing STYDRF1 or editing it without "skip verification" is refused (unverified questions / no answer key). STYWK01 cannot go to Draft while its sitting is upcoming.

## Recap Tests (`/recap-tests`)

- Six story tests: SKU7MQ (2 min, LaTeX), SKN4RV (3 min, +4/−1, LaTeX), SCE8LT (not timed), SMC3PW (2 min 30 s, +4/−1), STR6GH (2 min, LaTeX), SGN2XB (not timed, linked to no chapter).
- Delete SKU7MQ → refused: linked to a course chapter. Delete SGN2XB → works (restore with reset + seed).
- Recap tests have no published/hidden state.

## Daily Practice (`/daily-practice`)

- **IAT 2027 Daily Practice Problems**: ON, 6 chapters, 27 questions, 3 batches; chapter **Physics: Rotational Motion (under review)** is hidden. Questions run easy → hard with LaTeX.
- **NEST 2027 Daily Practice Problems**: OFF, 1 chapter, 3 questions, 1 batch (NEST Evening B).

## eBooks (`/ebooks`)

- **IAT 2027 Biology Handbook** (3 batches), **Physics Formula Book for IAT and NEST** (4 batches), **Organic Chemistry Reaction Map** (1 batch), **IAT 2026 Biology Handbook (old edition)** OFF (concluded 2026 batch).
- All show "Not protected": they reuse the PDF the local QA books use (book storage is not set up locally), 3 pages, 3 chapters each.

## Audio Recall (`/audio-recall`)

- Not seeded: the table `e_books_audio_recalls` does not exist locally (migration `2026_12_11_100001` is pending) and there is no audio/YouTube reference in the database to reuse.

## Class Notes (`/class-notes`)

- Syllabus filter **IAT and NEST 2027 Syllabus** → 7 visible notes, e.g. **Chemical Bonding - Shapes of Molecules (Fathima Ma'am)** (apostrophe) on STY27-IATC and STY27-NESTE, visible to Kochi Morning A, NEST Evening B and Calicut Regular.
- Include hidden → **Biomolecules - Draft Notes (to be corrected)** (hidden).
- Story notes point at a public sample PDF (13 KB), so deleting one removes no stored file.

## Video Library (`/video-content`)

- Search `Lecture` or a chapter name: 18 active story videos over the four subjects, instructors Rahul Krishnan / Fathima Beevi / Dr. Deepa Menon / Vinod Pillai. **Laws of Motion - Lecture 1 (2025 recording)** is inactive and not listed.
- Delete **Work, Energy and Power - Problem Session** → refused (used by a chapter). Story videos reuse the host keys of existing library videos.

## Edge cases to try

- Catalog: set a story item's selling price above the original price, or the free item's price to 0 → refused ("Prices must be greater than zero"). Map STY27-IATC to another course → refused.
- Question bank: verify **3477** without an answer → refused ("A verified question needs its answer").
- Exam wizard: add an unverified story question (3477) to an exam → refused unless skipped.
- Test series: add AITS 06 (draft) to a series → refused (not active).
- Long names: "IAT Chapter Test - Biology: Cell, Biomolecules and Cell Cycle", "IAT 2027 Biology and Chemistry Module Set (4 volumes)".
