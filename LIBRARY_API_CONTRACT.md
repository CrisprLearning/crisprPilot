# Library API Contract

Library Management v1.0. Backend: `crispr-api/app/Modules/Library`. Console page: [src/pages/LibraryPage.jsx](src/pages/LibraryPage.jsx) (Tools → Library), client wrapper [src/lib/libraryApi.js](src/lib/libraryApi.js).

**Principle:** one book = one library; one student = one library (through their batch); no cross-library borrowing or returning.

---

## 1. Conventions

- **Resource root:** `/api/admin/library`, header `X-Access-Token`.
- **Dates:** ISO-8601 UTC strings (`2026-12-15T18:29:59Z`), `null` when unset. A due date is the end of a day in the institute's timezone (Asia/Kolkata).
- **Money:** paise (`approxValue`, `amount`).
- **Envelopes:** single `{ "data": {…} }`; list `{ "data": […], "meta": { page, size, total, totalPages } }`; error `HTTP 4xx { "success": false, "error": { "code", "message", "fields"? }, …extra }`.
- **Permissions:**

| Key | Allows | Roles by default |
|---|---|---|
| `library.view` | every GET | ADMIN, LIBRARIAN |
| `library.issue` | issue, return, extend, mark a copy damaged / missed | ADMIN, LIBRARIAN |
| `library.edit` | libraries and their rules, categories, catalog titles and copies | ADMIN |
| `library.delete` | delete a title (high-risk) | SUPER_ADMIN only |

Any of view / edit / issue is enough to read.

---

## 2. Domain model

### Library

| Field | Type | Notes |
|---|---|---|
| `id`, `name` | | name unique (case-insensitive) |
| `locationId`, `locationName` | | the branch / physical location; a location can have several libraries |
| `status` | `active` \| `inactive` | nothing is issued from an inactive library |
| `batches` | `[{ id, name, active }]` | the batches allowed to use it. **A batch uses one library.** |
| `maxBooks` | int | books a student may hold at once (default 3) |
| `maxDays` | int | days a book may be kept (default 14) |
| `extensionAllowed` | bool | default true |
| `extensionDays`, `maxExtensions` | int | default 7 days, 1 extension |
| `blockWhenOverdue` | bool | refuse a new book while the student has an overdue one here (default false) |
| `counts` | `{ titles, copies, available, issued, overdue, damaged, missed }` | what it holds right now; retired copies are not counted |

### Category

`{ id, name, status: active | inactive, titles }`. Physics, Chemistry, Biology and Maths exist from the start. An inactive category is not offered for a new title; titles already under it keep it.

### Book (catalog title)

| Field | Notes |
|---|---|
| `id`, `libraryId`, `libraryName` | a title belongs to one library |
| `title`*, `author`* | mandatory |
| `publisher`, `edition`, `description` | optional |
| `categoryId`, `category` | optional |
| `isbn` | optional; ISBN-10/13 with or without hyphens; used once per library |
| `codePrefix`* | the Library Code / asset number, e.g. `LIB-CAL-001`; upper-case letters, digits, hyphens; unique everywhere |
| `rack`, `shelf` | where it is kept |
| `approxValue`* | paise; what a damaged / missed copy costs the student |
| `copiesTotal`, `copiesAvailable`, `copiesIssued`, `copiesDamaged`, `copiesMissed` | available = total − issued − damaged − missed. Retired copies are not counted. |
| `nextAvailableCopy` | `{ id, code }` \| null: the copy an issue by title would pick |
| `timesIssued`, `createdAt` | |

### Copy

`{ id, bookId, libraryId, code, status, notes, currentLoan, timesIssued, addedAt }`. `code` is `<codePrefix>-C<n>` (`LIB-CAL-001-C1`). `status`: `available` \| `issued` \| `damaged` \| `missed` \| `retired`. `issued` is set and cleared only by the loan endpoints.

### Loan (issue record)

| Field | Notes |
|---|---|
| `id`, `libraryId`, `libraryName` | the library it was issued from, and must be returned to |
| `copyId`, `copyCode`, `bookId`, `bookTitle` | |
| `studentId`, `studentName`, `studentMobile`, `batchId`, `batchName` | the batch that gave the student access at issue time |
| `issuedAt`, `originalDueAt`, `dueAt`, `returnedAt` | `returnedAt` null while out |
| `issuedBy`, `returnedBy` | admin names |
| `note`, `returnNote` | |
| `status` | `issued` \| `extended` \| `overdue` while out; `returned` once closed |
| `outcome` | null while out; `returned` \| `damaged` \| `missed` |
| `extensions` | `[{ from, to, at, by, note }]` |
| `extensionsLeft` | how many more the library allows |
| `daysOverdue`, `daysToDue` | calendar days; `daysToDue` null once overdue or returned |
| `returnedLate`, `daysLate` | returned after the due date |
| `charge` | `{ kind, amount }` \| null: what was charged to the caution deposit |

### Student

`{ id, name, mobile, email, batches: [{ id, name }], batchName, libraries: [{ id, name }], eligible, reason, holding, overdue }`. `libraries` are the active libraries of the student's current, active batches. With `libraryId` on the request, `eligible`, `holding` and `overdue` are for that library; `reason` says why not (`"Uses Library 2"`, `"Not in a batch that uses a library"`, `"Inactive or blocked student"`).

---

## 3. Endpoints

### Dashboard, libraries, categories

| Method | Path | Body / params | Returns |
|---|---|---|---|
| GET | `/stats` | `libraryId?` | `{ titles, copies, available, issued, overdue, dueThisWeek, damaged, missed, libraries: [{ id, name, status, …counts }] }` |
| GET | `/libraries` | | `Library[]`, active first |
| POST | `/libraries` | `{ name*, locationId*, batchIds[], status?, maxBooks?, maxDays?, extensionAllowed?, extensionDays?, maxExtensions?, blockWhenOverdue? }` | `201 Library` |
| PATCH | `/libraries/{id}` | any of the above; `batchIds` replaces the list | `Library` |
| GET | `/categories` | | `Category[]` |
| POST | `/categories` | `{ name* }` | `201 Category` |
| PATCH | `/categories/{id}` | `{ name?, status? }` | `Category` |

Errors: `409 duplicate_name`, `409 batch_in_other_library`, `422 validation_error`.

### Catalog

| Method | Path | Body / params | Returns |
|---|---|---|---|
| GET | `/books` | `q` (title, author, publisher, Library Code, ISBN, a copy's code), `libraryId`, `categoryId`, `availability` = `available` \| `out`, `page`, `size` (default 50, max 500) | `{ data: Book[], meta }` by title |
| GET | `/books/{id}` | | `Book & { copies: Copy[], loans: Loan[] }` (loans newest first) |
| GET | `/lookup` | `q`, `libraryId?` | `{ copy: (Copy & { book }) \| null, books: Book[] }`: the copy with exactly that code, and up to 8 titles matching by name / ISBN / Library Code |
| POST | `/books` | `{ libraryId*, title*, author*, codePrefix*, approxValue*, categoryId?, publisher?, edition?, isbn?, description?, rack?, shelf?, copies? (default 1) }` | `201 Book` |
| PATCH | `/books/{id}` | any of the above except `copies`. A new `codePrefix` re-codes the copies. `libraryId` can change only while no copy is issued. | `Book` |
| POST | `/books/{id}/copies` | `{ count* }` | `201 Copy[]`; codes continue from the highest |
| DELETE | `/books/{id}` | | `204`; the title and its copies leave the catalog, loan history stays |
| POST | `/copies/{id}/mark` | `{ status*: damaged \| missed \| available \| retired, amount?, note? }` | `{ copy, loan, charge }` |

Marking: a copy on the shelf is marked directly. A copy a student holds can only be marked `damaged` or `missed`: the loan is closed with that outcome and `amount` (default: the title's `approxValue`) is charged to the student's caution deposit; `charge.message` reads `Book "<Title>" marked Damaged — ₹450 deducted from Caution Deposit`. `available` / `retired` are for a copy that is not issued.

Errors: `409 duplicate_code`, `409 duplicate_isbn`, `409 has_open_loans` (move / delete while a copy is out), `409 copy_issued`, `404 not_found`, `422 validation_error`.

### Students

| Method | Path | Params | Returns |
|---|---|---|---|
| GET | `/students` | `q`, `libraryId?`, `size` (default 10, max 50) | `Student[]`: those who may borrow first; without `q`, only those |
| GET | `/students/{id}` | | `Student & { loans: Loan[] (open first), charges: Charge[], stats: { total, holding, overdue, returnedLate, charged } }` |

`Charge`: `{ id, loanId, bookId, bookTitle, copyCode, libraryId, libraryName, kind, amount, note, message, at, by }`.

### Loans

| Method | Path | Body / params | Returns |
|---|---|---|---|
| GET | `/loans` | `status` = `open` \| `issued` \| `extended` \| `overdue` \| `returned`, `q` (title, copy code, student name / mobile), `libraryId`, `studentId`, `bookId`, `copyId`, `sort` = `dueAt` \| `-issuedAt` (default), `page`, `size` | `{ data: Loan[], meta }` |
| POST | `/loans` | `{ studentId*, copyId \| copyCode \| bookId, libraryId?, dueAt?, note? }` | `201 Loan` |
| POST | `/loans/{id}/return` | `{ libraryId*, note? }` | `Loan` |
| POST | `/loans/{id}/extend` | `{ note? }` | `Loan` |

**Issue.** With `bookId` the first available copy is picked. Issue date = now; due date = issue date + the library's `maxDays` (end of day) unless an earlier `dueAt` (a date) is given. Checks, in order:

| HTTP | code | when |
|---|---|---|
| 404 | `not_found` | unknown copy / title / student |
| 409 | `no_copy_available` | `bookId` given and every copy is out or unavailable |
| 409 | `copy_issued` | copy already out (`loan`: the open loan) |
| 409 | `copy_unavailable` | copy is damaged / missed / retired |
| 409 | `wrong_library` | `libraryId` given and the copy belongs to another library |
| 409 | `library_inactive` | |
| 403 | `student_inactive` | inactive or blocked student |
| 403 | `student_not_allowed` | not in an active batch assigned to this library |
| 409 | `max_books_reached` | "Student already holds maximum 3 books." (`holding`, `maxBooks`) |
| 409 | `student_overdue` | library has `blockWhenOverdue` and the student has an overdue book there |
| 422 | `validation_error` | `dueAt` in the past, or later than issue date + `maxDays` |

**Return.** `libraryId` is the library taking the book back and must be the loan's own: otherwise `409 wrong_library` ("This book was issued from Library 1 and must be returned to Library 1 only.", with `libraryId`, `libraryName`). `409 already_returned`.

**Extend.** The due date moves on by the library's `extensionDays` and the change is appended to `extensions`. `409 extension_not_allowed`, `409 max_extensions_reached`, `409 already_returned`.

---

## 4. Screens → endpoints

| Screen area | Calls |
|---|---|
| Library switcher, header stats | `GET /libraries`, `GET /stats?libraryId=` |
| Issued tab (who holds what now), Overdue & due tab | `GET /loans?status=open&sort=dueAt&size=500&libraryId=` |
| Issue Book | `GET /lookup` → `GET /students?libraryId=` → `POST /loans` |
| Return / Extend / Mark missed-damaged on a loan | `POST /loans/{id}/return`, `/extend`, `POST /copies/{id}/mark` |
| Catalog tab, Add / Edit Title, Add copies | `GET /books`, `POST /books`, `PATCH /books/{id}`, `POST /books/{id}/copies` |
| Book History drawer | `GET /books/{id}` |
| Student History drawer | `GET /students/{id}` |
| History tab | `GET /loans?status=&q=&page=&size=` |
| Libraries tab (create, settings, categories) | `POST` / `PATCH /libraries`, `GET` / `POST` / `PATCH /categories` |

---

## 5. Not in v1

- Fine calculation (overdue is only flagged and listed).
- A student-facing extension request: the librarian approves an extension at the desk on the student's behalf.
- The caution-deposit deduction is recorded as a library charge against the student (`library_charges`); it does not post to a fee ledger.

## 6. Demo data

`php artisan db:seed --class=LibraryDemoSeeder` (four libraries, seven titles, twelve students "Lib Demo …", loans in every state); `LibraryDemoResetSeeder` removes it.
