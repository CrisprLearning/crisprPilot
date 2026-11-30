# Admissions API Contract

The API behind the **Admission Workflow** page (`/admission-workflow`,
`src/pages/AdmissionWorkflowPage.jsx`) and the **Move to Interest Pool** action
on Leads. The client is `src/lib/admissionsApi.js`; the server is
`crispr-api/app/Modules/Admission` (tests in
`tests/Feature/Admission/AdminAdmissionTest.php`).

## Workflow

A course with Admission Flow on is **invite-only** and takes students in through
three pools:

```
Leads  -->  interest  -->  shortlist  -->  selection  -->  batch
```

- An **application** is one lead on one course. `(courseId, leadId)` is unique,
  so a student is in exactly one pool of a course at a time.
- Moves go forward one pool at a time. Leads enter `interest` only. Staff move
  `interest -> shortlist` after screening. `shortlist -> selection` happens only
  by **paying through the Pay & Join invite**; no endpoint does it by hand.
- One exception, for admins: `shortlist -> interest` (move back), with a reason.
- Every move and email is written to the application's timeline.
- Screening (interview or online exam) happens outside the system; staff record
  the result.

## Conventions

- Base path `/api/admin/admissions`, authenticated with `X-Access-Token`.
- Success: `{ "success": true, "data": ... }`.
- Errors: the standard shape in `crispr-api/docs/API_ERRORS.md`. `message` is
  shown to staff as is.
- Dates are ISO 8601 strings (IST offset); batch `dateStart` / `dateEnd` are
  `YYYY-MM-DD`. Amounts are whole paise (100 = ₹1.00; `paidAmount`, `sellingPrice`,
  a payment event's `meta.amount`), shown by the console with `formatMoney`.
- Bulk actions take up to 500 ids and return
  `{ "applications": [...], "failed": [{ "id", "message" }] }` with a 200: each
  student succeeds or fails alone.

## Permissions

| Key | Allows | Granted by migration to |
|---|---|---|
| `admissions.view` | Open the page, read the pools and timelines | ADMIN, MARKETING |
| `admissions.edit` | Add leads, screening results, emails, shortlist, remove, add to batch | ADMIN, MARKETING |
| `admissions.manage` | Course setup (Admission Flow on/off) and Move Back to Interest | ADMIN |

## Models

### Course

```json
{
  "id": 40, "code": "NEET-27", "title": "NEET 2027", "sellingPrice": 2500000, "active": true,
  "admissionFlow": true, "inviteOnly": true,
  "screeningType": "interview", "inviteValidDays": 7,
  "counts": { "interest": 6, "shortlist": 4, "selection": 3 }, "applicationCount": 13
}
```

`id` is the catalog item id. `screeningType`: `interview` | `exam` | `both` |
`none`. `inviteOnly` is always equal to `admissionFlow`. `counts` and
`applicationCount` come only from `GET /courses`.

### Application

```json
{
  "id": 8, "courseId": 40, "leadId": 51, "candidateId": 5587,
  "name": "Ananya Iyer", "mobile": "9846000000", "email": "ananya@example.com",
  "leadSource": "Website", "interestLevel": "High", "leadStatus": "In Progress",
  "stage": "selection", "status": "active", "statusLabel": "Selected - Paid",
  "stageEnteredAt": "2026-11-27T03:18:16+05:30",
  "addedAt": "2026-11-17T03:12:11+05:30", "addedBy": "Priya",
  "screeningType": "interview", "screeningResult": "pass", "rejectReason": null,
  "screeningEmailAt": "2026-11-17T04:12:11+05:30",
  "inviteStatus": "used", "inviteSentAt": "…", "inviteExpiresAt": "…",
  "order": { "id": 8000213, "paymentStatus": "paid", "paidAmount": 2500000, "paidAt": "…" },
  "batch": { "id": 101, "name": "NEET 2027 - Alpha" }, "batchAddedAt": "…",
  "welcomeEmailAt": null
}
```

- `stage`: `interest` | `shortlist` | `selection`.
- `status`: `active` | `rejected` (failed screening and marked Rejected; stays in
  `interest`). A removed application is never returned.
- `statusLabel`: `Interested`, `Rejected`, `Shortlisted`, `Invited to pay`,
  `Selected - Paid`, `Admitted - In Batch <name>`.
- `screeningResult`: `pending` | `pass` | `fail`.
- `inviteStatus`: `none` | `active` | `expired` | `used`.
- `candidateId`, `order`: set once the student has paid. `email` is `null` when
  the lead has none; the UI then disables the email actions.

## Admin endpoints

### Course setup

| | |
|---|---|
| `GET /courses` | Courses with Admission Flow on, with pool counts |
| `GET /catalog-courses` | Every catalog course with its setup, for the setup panel |
| `PUT /courses/{courseId}` | `{ admissionFlow, screeningType, inviteValidDays }` (1 to 90 days). `admissions.manage` |

Switching the flow off returns the course to direct purchase, hides its pools and
stops its invites; applications are kept and return when it is switched on again.

### Pools

| | |
|---|---|
| `GET /courses/{courseId}/applications` | Every application of the course, all pools, unpaginated. Picks up payments first |
| `GET /courses/{courseId}/batches` | Active, not ended batches that have the course: `{ id, name, dateStart, dateEnd, capacity, mappedCount }` |
| `GET /applications/{id}/timeline` | `{ application, events }` |
| `POST /courses/{courseId}/applications` | `{ leadIds, note? }` Leads to Interest Pool. `failed[].id` is the lead id; a lead already in a pool of the course is skipped |
| `POST /applications/screening` | `{ ids, result, reject?, reason? }` Interest only. `reject` (with `result: "fail"`) marks Rejected and needs `reason`; pass or pending clears a rejection |
| `POST /applications/move-to-shortlist` | `{ ids, note? }` Records the result as Pass. Refused for Fail or Rejected |
| `POST /applications/{id}/move-back` | `{ reason }` Shortlist to Interest; revokes the invite. `admissions.manage` |
| `POST /applications/remove` | `{ ids, reason? }` Interest or Shortlist only. Returns `{ removed: [id], failed }` |
| `POST /applications/add-to-batch` | `{ ids, batchId }` Selection only, all or nothing. Returns `{ applications, batch }` |

Timeline event `type`s: `added`, `email` (with `template`, `templateLabel`,
`meta.to`), `screening_result`, `rejected`, `moved`, `moved_back`, `removed`,
`payment` (`meta.orderId`, `meta.amount`), `batch_added` (`meta.batchName`). Each
has `fromPool`, `toPool`, `note`, `by`, `at`.

### Emails

| | |
|---|---|
| `POST /applications/email-preview` | `{ id, template, fields }` returns `{ to, subject, html }`; sends nothing |
| `POST /applications/send-email` | `{ ids, template, fields }` |

| `template` | Sent from | `fields` |
|---|---|---|
| `interview` | Interest | `date`* (`YYYY-MM-DD`), `time`*, `venue`* (link or venue), `instructions` |
| `exam` | Interest | `date`*, `time`, `duration`*, `link`* (http/https), `login`, `syllabus` |
| `invite` | Shortlist | `note` |
| `welcome` | Selection | `note` |

A student fails alone when in another pool, rejected, without an email address,
or when the send fails (nothing is recorded then). The `invite` email carries a
**Pay & Join** button to
`<ADMISSIONS_CHECKOUT_URL>?addItem=<CATALOG_CODE>&invite=<TOKEN>` (default
`https://securecheckout.crisprlearning.com/cart`). The token is unique per
student, stored only as a hash, and valid for the course's `inviteValidDays`.
Sending again replaces the earlier link.

## Checkout and invite endpoints

| | |
|---|---|
| `GET /api/public/admissions/invites/{token}` | `{ status: valid\|expired\|used\|invalid, course, expiresAt }`. No student details |
| `GET /api/public/admissions/invite-only-courses` | `{ codes: [...] }` courses that cannot be bought without an invite |
| `GET /api/student/admissions/invites/{token}` | Same as the public one, for the signed-in student; refused when not theirs |

`POST /api/student/checkout/validate-user-cart` and `/process-purchase` refuse a
cart holding an invite-only course unless the buyer has a live invite. The invite
is matched to the buyer by **mobile number** (lead phone = the account's
registered mobile, last 10 digits), so a forwarded link fails on another account.
Both take an optional `inviteToken` (the link's `invite`).

On a paid order (`acknowledge-purchase`) the buyer's application moves to
`selection`, the invite is marked used and the timeline gets a `payment` event.
Orders paid elsewhere (the website checkout on the legacy API, or a manual order)
are picked up the next time the course's pools are read: a paid order for the
course by the invited mobile number, placed after the invite was sent.

## Error codes

| Status | Code | When |
|---|---|---|
| 404 | `course_not_found` | No such course |
| 409 | `admission_flow_off` | The course does not have Admission Flow on |
| 404 | `application_not_found` | The application does not exist or was removed |
| 409 | `invalid_stage_transition` | Not in the pool the action needs |
| 409 | `already_mapped` | A student already has a batch |
| 409 | `batch_not_open` | The batch is not active or does not have this course |
| 409 | `batch_full` | Not enough seats for the group |
| 422 | `validation_error` | Bad input; `error.fields` names the field |
| 403 | `invite_only` | Checkout: "This course is invite-only. Please contact us." |
| 403 | `invite_not_yours` | Checkout: the invite was sent to another mobile number |
| 410 | `invite_expired` | Checkout: the invite has expired |
| 409 | `invite_used` | Checkout: the invite was already used |
| 404 | `invite_invalid` | Checkout: unknown or withdrawn invite |

On a 404 or 409 the page shows `message` and reloads the pools, since another
admin has probably changed them.

## Leads

`GET /api/admin/leads` and `GET /api/admin/leads/{id}` return `admissions` on
each lead, one entry per course whose pool the lead is in:

```json
{ "applicationId": 8, "courseId": 40, "courseCode": "NEET-27", "courseTitle": "NEET 2027",
  "pool": "interest", "poolLabel": "Interest Pool", "status": "active", "statusLabel": "Interested" }
```

The lead's own status is not changed by admissions.

## Website checkout (legacy API and secureCheckout)

The website checkout runs on the legacy PHP API in `CrisprTechApp`, which applies
the same rules from `common/admission-invites.php` (keep it in step with
`AdmissionService::assertCanBuy` / `orderPaid`):

| | |
|---|---|
| `public/courses.php` | Each item carries `inviteOnly` |
| `public/admission-invite.php?token=` | `{ status, course: { code, title }, expiresAt }`, as the public endpoint above |
| `user/checkout/validate-user-cart.php`, `process-purchase.php` | Refuse an invite-only course without a live invite; take an optional `inviteToken`. The message is the same wording as the codes above |
| `user/checkout/acknowledge-purchase.php` | Moves the buyer to the Selection Pool, marks the invite used, writes the `payment` event |

`secureCheckout` opens the Pay & Join link as `/cart?addItem=<code>&invite=<token>`.
For an invite-only course it adds the item only when the invite is valid, and
otherwise shows "Join upon invite only" with the reason (no invite, expired, used,
not valid). The invite is kept with the cart and sent as `inviteToken` when the
cart is priced and when the order is created; an invite that belongs to another
mobile number is refused by the server once the student logs in.

Where the admission tables do not exist yet (the crispr-api migration has not
run), the legacy scripts treat nothing as invite-only.

## Not built yet

1. **Course pages on the main site and the mobile app** do not show "Join Upon
   Invite Only" or hide their Buy button. `public/courses.php` now says which
   courses are invite-only, and checkout refuses the purchase either way.
2. **Screening inside the system** (scheduling interviews, hosting the exam) is
   out of scope for v1: results are entered by hand.
