# Library API Contract

Source of truth for the UI: [src/pages/LibraryPage.jsx](src/pages/LibraryPage.jsx) (admin portal, Tools → Library) and the CrisprPilotApp mobile app (`lib/features/library/`). Both clients talk to the same endpoints; the mobile app is the lighter counter-side UI (issue / return / overdue), the portal adds catalog, copy locations, due list and full history.

Client wrapper: [src/lib/libraryApi.js](src/lib/libraryApi.js). Until the module is deployed the portal falls back to a local demo ledger ([src/data/libraryDemo.js](src/data/libraryDemo.js)) with exactly these shapes.

Follows the project's existing conventions in [src/lib/api.js](src/lib/api.js) and the style of [LEADS_API_CONTRACT.md](LEADS_API_CONTRACT.md).

---

## 1. Conventions

- **Base URL:** `BASE_URL` from [src/lib/api.js](src/lib/api.js) (`http://127.0.0.1:3004/api` locally, `https://crisprtech.app/api` in prod).
- **Resource root:** `/admin/library`
- **Auth header:** `X-Access-Token: <token>` on every request.
- **Timestamps:** ISO-8601 UTC strings. Due dates are stored as the end of the chosen day in the institute's timezone (the client sends `23:59` local converted to UTC).
- **IDs:** server-generated strings (or integers); the client never parses them.
- **Envelopes:** single `{ "data": {...} }`, list `{ "data": [...], "meta": { page, size, total, totalPages } }`, errors `HTTP 4xx/5xx { "success": false, "error": { "code", "message", "fields?" } }` (see `crispr-api/docs/API_ERRORS.md`). `code` is lower_snake_case and stable.
- **Permissions (RBAC keys, see [src/lib/permissions.js](src/lib/permissions.js)):**
  - `library.view` — every GET below
  - `library.edit` — create/update/delete titles, add/update copies
  - `library.issue` — issue, return, extend loans
  - `library.delete` — delete titles and loan records (high-risk)

---

## 2. Domain model

Three levels. A **Book** is a title in the catalog. Each physical copy of it is a **Copy** with its own unique code (printed/barcoded on the book) and a shelf location. A **Loan** is one copy issued to one student until it is returned.

### Book (catalog title)

| Field | Type | Notes |
|---|---|---|
| `id` | string | |
| `title` | string | required |
| `author` | string | |
| `publisher` | string | |
| `isbn` | string | |
| `edition` | string | free text, e.g. `"2024 ed."` |
| `category` | string | e.g. `Physics`, `Chemistry`, `Biology`, `Question bank` |
| `codePrefix` | string | required, unique per title, upper-case, e.g. `LIB-PHY-001`. Copy codes are `<codePrefix>-01`, `-02`, … |
| `description` | string | |
| `createdAt` | timestamp | |
| **derived** | | always present on reads |
| `copiesTotal` | int | all copies regardless of status |
| `copiesAvailable` | int | `status = available` |
| `copiesIssued` | int | `status = issued` |
| `copiesUnavailable` | int | `lost + damaged + retired` |
| `locations` | string[] | distinct `"<locationName> · <almirah>"` labels across copies (catalog table summary) |
| `timesIssued` | int | total loans ever, across copies |

### Copy (one physical book)

| Field | Type | Notes |
|---|---|---|
| `id` | string | |
| `bookId` | string | |
| `code` | string | **unique across the whole library**; this is what the counter scans/types |
| `status` | enum | `available` \| `issued` \| `damaged` \| `lost` \| `retired`. `issued` is set/cleared only by the loan endpoints. |
| `condition` | enum | `good` \| `fair` \| `damaged` |
| `locationId` | string \| null | a physical branch from `/admin/location/list` |
| `locationName` | string | denormalised for display |
| `almirah` | string | almirah / rack label, e.g. `A1` |
| `shelf` | string | shelf / row label, e.g. `S2` |
| `notes` | string | |
| `addedAt` | timestamp | |
| **derived** | | |
| `currentLoan` | Loan \| null | the open loan when `status = issued` |
| `timesIssued` | int | |

### Loan

| Field | Type | Notes |
|---|---|---|
| `id` | string | |
| `copyId`, `copyCode` | string | copy snapshot |
| `bookId`, `bookTitle` | string | title snapshot |
| `studentId`, `studentName`, `studentMobile` | string | student snapshot (candidate) |
| `batchId`, `batchName` | string \| null | the active batch that made the student eligible at issue time |
| `issuedAt` | timestamp | server time at issue |
| `dueAt` | timestamp | |
| `returnedAt` | timestamp \| null | `null` while open |
| `issuedBy`, `returnedBy` | string \| null | admin display names, from the request context |
| `note` | string | |
| `extensions` | `[{ from, to, at, by }]` | one entry per due-date extension |
| **derived** | | |
| `status` | enum | `open` \| `overdue` \| `returned` (`overdue` = open and `dueAt < now`) |
| `daysOverdue` | int | 0 unless overdue |
| `daysToDue` | int \| null | calendar days from today to `dueAt`; `null` once returned; 0 = due today; negative never happens because `status` becomes `overdue` |
| `returnedLate` | bool | `returnedAt > dueAt` |

### Student (lookup row)

| Field | Type | Notes |
|---|---|---|
| `id` | string | candidate id (same id as `/student-360?id=`) |
| `name`, `mobile`, `email` | string | |
| `batchId`, `batchName` | string \| null | the student's **active** batch, if any |
| `batchActive` | bool | |
| `eligible` | bool | **`true` only when the student is enrolled in a batch that is currently active.** Only eligible students may be issued a book. |

---

## 3. Endpoints

### 3.1 Dashboard

`GET /admin/library/stats` → `{ data: { titles, copies, available, issued, overdue, dueThisWeek } }`

`dueThisWeek` counts open, not-yet-overdue loans due within the next 7 days.

### 3.2 Catalog

| Method | Path | Body / params | Returns |
|---|---|---|---|
| GET | `/admin/library/books` | `q` (title/author/prefix/isbn/category), `category`, `page`, `size` (default 50) | `{ data: Book[], meta }` sorted by title |
| GET | `/admin/library/books/{id}` | | `{ data: Book & { copies: Copy[], loans: Loan[] } }` — loans across all copies, newest first |
| POST | `/admin/library/books` | `{ title*, author, publisher, isbn, edition, category, codePrefix*, description, copies?: int, location?: { locationId, locationName, almirah, shelf } }` | `201 { data: Book }`. When `copies > 0` that many copies are created up front, coded `<codePrefix>-01…`, all at `location`. |
| PATCH | `/admin/library/books/{id}` | partial Book (no `copies`) | `{ data: Book }` |
| DELETE | `/admin/library/books/{id}` | | `204`. Removes the title, its copies and their loan history. |

Errors: `409 duplicate_code` (prefix already used), `409 has_open_loans` (delete while a copy is issued), `422 validation_error`.

### 3.3 Copies

| Method | Path | Body / params | Returns |
|---|---|---|---|
| POST | `/admin/library/books/{bookId}/copies` | `{ count?: int (default 1), codes?: string[], location?: {...} }` | `201 { data: Copy[] }`. Codes continue from the highest existing `-NN` for the title unless `codes` is given explicitly. |
| PATCH | `/admin/library/copies/{copyId}` | `{ code?, status?, condition?, locationId?, locationName?, almirah?, shelf?, notes? }` | `{ data: Copy }` |
| GET | `/admin/library/copies/lookup` | `code` (case-insensitive, trimmed) | `{ data: Copy & { book: Book } }` |

Errors: `404 not_found` (unknown code), `409 duplicate_code`, `409 copy_issued` (changing status of an issued copy; it must be returned first), `422 validation_error` (`status = issued` via PATCH is rejected — use the loan endpoints).

### 3.4 Students

| Method | Path | Body / params | Returns |
|---|---|---|---|
| GET | `/admin/library/students` | `q` (name / mobile / email / batch), `size` (default 10) | `{ data: Student[] }` — include non-eligible matches with `eligible: false` so the UI can explain why |
| GET | `/admin/library/students/{studentId}` | | `{ data: Student & { loans: Loan[], stats: { total, holding, overdue, returnedLate } } }` — loans newest first, open ones included |

Eligibility rule: a student is eligible when they are enrolled (`/admin/enrollment` roster) in at least one batch whose status is active today. Blacklisted / blocked candidates are not eligible.

### 3.5 Loans

| Method | Path | Body / params | Returns |
|---|---|---|---|
| GET | `/admin/library/loans` | `status` = `open` \| `overdue` \| `returned` (omit for all), `q`, `studentId`, `bookId`, `copyId`, `dueBefore`, `page`, `size` (default 50), `sort` (`dueAt`, `-issuedAt` default) | `{ data: Loan[], meta }` |
| POST | `/admin/library/loans` | `{ copyId? \| copyCode?, studentId*, dueAt*, note? }` | `201 { data: Loan }`. Sets the copy to `issued`; stamps `issuedBy` from the token. |
| POST | `/admin/library/loans/{id}/return` | `{ condition?: good\|fair\|damaged\|lost, note? }` | `{ data: Loan }`. Sets `returnedAt`, `returnedBy`; copy goes back to `available`, or to `damaged` / `lost` when that condition is given. |
| POST | `/admin/library/loans/{id}/extend` | `{ dueAt* }` | `{ data: Loan }`. Appends to `extensions`. |
| DELETE | `/admin/library/loans/{id}` | | `204`. History correction only (`library.delete`); if the loan was still open the copy becomes `available`. |

Errors on issue:

| HTTP | code | when | extra |
|---|---|---|---|
| 404 | `not_found` | unknown copy / student | |
| 409 | `copy_issued` | copy already out | `loan`: the open Loan, so the UI can offer "mark returned" |
| 409 | `copy_unavailable` | copy is `lost` / `damaged` / `retired` | |
| 403 | `student_not_enrolled` | student has no active batch | |
| 422 | `validation_error` | missing / past `dueAt` | `fields` |

Return / extend: `409 already_returned`.

---

## 4. Screens → endpoints

**Admin portal (Tools → Library)**

| Screen area | Calls |
|---|---|
| Header stats | `GET /stats` |
| Scan box / Issue Book modal | `GET /copies/lookup?code=` → `GET /students?q=` → `POST /loans`; if the copy is already out the modal offers `POST /loans/{id}/return` |
| Issued tab, Due list tab (overdue / today / 7 days / later) | `GET /loans?status=open&sort=dueAt&size=500` (bucketed client-side) |
| Catalog tab | `GET /books?size=500`; Add Title → `POST /books`; row → Title Details |
| Title Details drawer | `GET /books/{id}` (copies with location + holder, issue history across copies); Edit → `PATCH /books/{id}`; Add copies → `POST /books/{id}/copies`; copy pencil → `PATCH /copies/{id}`; Delete → `DELETE /books/{id}` |
| Student history drawer (any student name) | `GET /students/{id}`; Return / Extend from here too |
| History tab | `GET /loans?status=&q=&page=&size=&sort=-issuedAt`; Export CSV re-queries with `size=5000` |
| Return / Extend buttons | `POST /loans/{id}/return`, `POST /loans/{id}/extend` |

**CrisprPilotApp (mobile)** — Issued / Overdue / Books tabs, Issue book flow, book detail with issue history: the same `GET /loans`, `GET /books`, `GET /books/{id}`, `GET /copies/lookup`, `GET /students`, `POST /loans`, `/return`, `/extend`. The mobile `Book.copies` integer maps to `copiesTotal`; its `Book.code` maps to `codePrefix`; `Loan.studentId/Name/Mobile` are unchanged.

---

## 5. Sample payloads

```jsonc
// GET /admin/library/copies/lookup?code=LIB-PHY-001-03
{
  "data": {
    "id": "cp_1_3", "bookId": "bk_1", "code": "LIB-PHY-001-03",
    "status": "available", "condition": "good",
    "locationId": "loc_tvm", "locationName": "Trivandrum Institute", "almirah": "A1", "shelf": "S2",
    "notes": "", "addedAt": "2026-07-05T10:00:00Z",
    "currentLoan": null, "timesIssued": 1,
    "book": { "id": "bk_1", "title": "Concepts of Physics Vol. 1", "author": "H. C. Verma",
              "category": "Physics", "codePrefix": "LIB-PHY-001",
              "copiesTotal": 5, "copiesAvailable": 2, "copiesIssued": 3, "copiesUnavailable": 0 }
  }
}

// POST /admin/library/loans
{ "copyCode": "LIB-PHY-001-03", "studentId": "st_2", "dueAt": "2026-11-16T18:29:00Z", "note": "" }

// 201
{
  "data": {
    "id": "ln_13", "copyId": "cp_1_3", "copyCode": "LIB-PHY-001-03",
    "bookId": "bk_1", "bookTitle": "Concepts of Physics Vol. 1",
    "studentId": "st_2", "studentName": "Diya Nair", "studentMobile": "9876501234",
    "batchId": "b1", "batchName": "NEET 2026 Morning",
    "issuedAt": "2026-11-02T14:55:10Z", "dueAt": "2026-11-16T18:29:00Z", "returnedAt": null,
    "issuedBy": "Priya Sharma", "returnedBy": null, "note": "", "extensions": [],
    "status": "open", "daysOverdue": 0, "daysToDue": 14, "returnedLate": false
  }
}

// 409 when the copy is already out
{ "success": false, "error": { "code": "copy_issued", "message": "This copy is already with Aarav Menon" },
  "loan": { "id": "ln_2", "studentName": "Aarav Menon", "dueAt": "2026-10-27T18:29:00Z", "status": "overdue", "daysOverdue": 6 } }
```
