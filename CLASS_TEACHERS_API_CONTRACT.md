# Class Teachers API Contract

Class teachers are part of the Batches API, which crispr-api now implements.
The full reference is `docs/BATCHES_API.md` in the crispr-api repository; the
frontend client is `src/lib/batchesApi.js`.

What changed from the earlier draft of this contract:

- A batch has **any number** of class teachers (instructors and mentors), not
  at most one. `list-batches` rows carry `classTeachers`, an array of
  `{ type, id, name, mobile, email, photo }`. `classTeacher` (the first of
  them, or `null`) is still there for a client that shows one.
- They are saved as a whole list with
  `POST /api/admin/enrollment/set-batch-class-teachers?batchId={id}` and
  `{ "teachers": [{ "type": "instructor" | "mentor", "id": 12 }] }`. An empty
  list removes them all. The single-teacher `set-batch-class-teacher` endpoint
  of the draft was never built.
- Storage is the `batch_class_teachers` table, not two columns on
  `candidate_batches`.
- A teacher's `mobile` and `email` come back `null` unless the caller holds
  `instructors.view` (instructors) or `mentors.edit` (mentors), the same rule
  the people directory follows.

| Status | Code | When |
|---|---|---|
| 200 | | Saved. `data` is the batch as `list-batches` returns it. |
| 404 | `not_found` | Batch not found. |
| 409 | `batch_frozen` | Batch is frozen. |
| 422 | `teacher_not_found` | The instructor or mentor does not exist. |
| 422 | `invalid_request` | A teacher without a valid `type` and `id`, or more than 10 of them. |

The picker still reads `GET /admin/people/instructor/list` and
`GET /admin/people/mentor/list`, and the Class Teachers view pages through
`list-batches` and keeps the batches running today.
