# Admissions API Contract

Backend contract for the **Admission Workflow** page (`/admission-workflow`,
`src/pages/AdmissionWorkflowPage.jsx`). None of these endpoints exist yet. The
client is `src/lib/admissionsApi.js`. Until the API is there, the page falls
back to `src/data/admissionsDemo.js` on localhost only; in any other environment
it shows the load error.

## Workflow

An **application** is one student on one course. It is in exactly one pool:

```
interest  -->  shortlist  -->  selection  -->  (mapped to a batch)
```

- Moves are **forward only and one pool at a time**. The server must enforce
  this; the UI's restrictions are not a safeguard.
- Interviews, screening tests and payment happen outside this system, so no move
  depends on an invite, a letter or a payment record. The UI warns, but does not
  block, when Confirm Selection is used before a letter was sent.

## Conventions

- Base path `/api/admin/admissions`, authenticated with `X-Access-Token`.
- Success: `{ "success": true, "data": ... }`.
- Errors: the standard shape in `crispr-api/docs/API_ERRORS.md`. `message` is
  shown to staff as is.
- Dates are ISO 8601 strings, except the batch `dateStart` / `dateEnd`, which
  are `YYYY-MM-DD`.

## Permissions

Add both to `App\Enums\Permission`, then grant them to roles. They are in
`src/lib/permissions.js` already.

| Key | Allows |
|---|---|
| `admissions.view` | Open the page and read all `GET` endpoints |
| `admissions.edit` | Every `POST` endpoint; without it the page is read-only |

Until a role has `admissions.view`, its users do not see the page. Only `*`
(super admin) works before this is done.

## Models

### Application

```json
{
  "id": 8,
  "courseId": 10,
  "candidateId": 5008,
  "name": "Ananya Iyer",
  "email": "ananya@example.com",
  "mobile": "9846000000",
  "stage": "shortlist",
  "stageEnteredAt": "2026-10-30T09:12:00+05:30",
  "invitedAt": "2026-10-23T10:00:00+05:30",
  "selectionLetterSentAt": "2026-11-01T16:40:00+05:30",
  "batch": null
}
```

- `stage`: `interest` | `shortlist` | `selection`.
- `email`: `null` when the student has none. The UI then disables the email
  actions.
- `invitedAt` / `selectionLetterSentAt`: time of the latest send, `null` if never
  sent.
- `batch`: `{ "id": 101, "name": "Yearlong 2027 - Alpha" }` once mapped, otherwise
  `null`.

### Batch

```json
{
  "id": 101,
  "courseId": 10,
  "name": "Yearlong 2027 - Alpha",
  "dateStart": "2026-12-01",
  "dateEnd": "2027-11-30",
  "capacity": 40,
  "mappedCount": 28
}
```

`capacity` is `null` when the batch has no limit.

## Endpoints

### `GET /courses`

Courses that use the workflow, each with `id`, `code`, `title` and
`applicationCount` (students across all three pools).

```json
{ "id": 10, "code": "CR0010", "title": "Yearlong Course", "applicationCount": 11 }
```

### `GET /courses/{courseId}/applications`

Every application on the course, in all pools, as an array. The board filters
and sorts on the client, so this is not paginated.

### `GET /courses/{courseId}/batches`

Open batches for the course, as an array: enrolled to the course, not frozen and
not ended. Include full batches; the UI shows them as disabled.

### `POST /applications/send-invite`

Emails the interview or screening test invite. Also used for resends.

Request: `{ "ids": [1, 2, 5] }`

Response `data`:

```json
{
  "applications": [ { "...": "each application that was sent" } ],
  "failed": [ { "id": 5, "message": "Nikhil Thomas has no email address." } ]
}
```

Partial failure is a 200. Each ID fails on its own if it is not in `interest`, has
no email, or the send fails. Sets `invitedAt`.

### `POST /applications/{id}/move-to-shortlist`

`interest` to `shortlist`. Sets `stageEnteredAt`. Returns the application.

### `POST /applications/{id}/send-selection-letter`

Only in `shortlist`. Emails the letter and sets `selectionLetterSentAt`. Also used
for resends. Returns the application. `422 email_missing` if there is no email.

### `POST /applications/{id}/confirm-selection`

`shortlist` to `selection`. Sets `stageEnteredAt`. Returns the application.

### `POST /applications/{id}/map-to-batch`

Request: `{ "batchId": 101 }`

Only in `selection`, and only once. Adds the student to the batch the same way as
`/admin/enrollment/add-candidates-to-a-batch`, and returns the application with
`batch` set.

## Error codes

| Status | Code | When |
|---|---|---|
| 404 | `application_not_found` | The application does not exist |
| 409 | `invalid_stage_transition` | Not in the pool this action needs (backward, skipped or repeated move) |
| 409 | `already_mapped` | The student already has a batch |
| 409 | `batch_not_open` | The batch is frozen, ended or not on this course |
| 409 | `batch_full` | The batch is at capacity |
| 422 | `email_missing` | The student has no email address |

On a 404 or 409 the page shows `message` and reloads the board, since another
admin has probably changed it.

## Open questions

1. **How do students enter the Interest Pool?** The page has no "add" action.
   Should applications be created from a course purchase, a converted lead, the
   admission form, or by an admin on this page?
2. **Email content.** Who owns the invite and selection letter templates, and does
   the invite need a date, venue or test link entered at send time?
3. **Mapping mistakes.** A mapped student has no "change batch" action here. Is
   removing them in Batch Management and mapping again acceptable, and should that
   clear `batch`?
4. **Course enrolment.** Should Map to Batch also enrol the student in the course,
   or does that stay a separate step in Batch Management?
