# Live Class Room — API Contract (host room, attendance, reactions)

Extends `LIVE_CLASS_SCHEDULER_API_CONTRACT.md` / crispr-api `docs/LIVE_CLASSES_API.md`.
Everything in those documents still holds unless this one says otherwise.

Consumers:

| App | Repo | Uses |
|---|---|---|
| Admin portal `/live-class-scheduler` | `crisprPilot` | §2 (class body changes), §3 (host access), §4 (attendance) |
| Host room (`rooms.crisprlearning.com`) | `liveClassroom` | §5 (host room API) |
| Student apps (web / Flutter) | — | §6 (participant API) — not built yet, specified so attendance and reactions have a source |

**Status: implemented in crispr-api** (`app/Modules/LiveClass`, migration
`2026_11_13_100002_create_live_class_room_tables`). The reference for the wire
format is now `crispr-api/docs/LIVE_CLASSES_API.md` §9–§12; this document is the
design it was built from, kept in step where the build differed (marked
"As built").

`liveClassroom/mock/server.mjs` is an in-memory stand-in for §2–§5 with
simulated students, for working on the front-ends without the backend.

Conventions are the house ones: base `{API_HOST}/api`, ULID class ids, ISO‑8601
timestamps, `{ data }` envelopes, errors as
`{ success: false, error: { code, message, fields? } }` with a real HTTP status
and lower_snake `code`.

---

## 1. What changes for an existing class

| Topic | Before | Now |
|---|---|---|
| Streaming mode | `system` or `youtube` | The admin form only offers **`youtube`**. `system` stays valid for old rows. |
| `webinar_mode` on a YouTube class | forced `true` | **stored as sent.** It no longer describes the video (always one-way) but the room: when `true`, participants cannot chat at all. |
| `ask_to_join` on a YouTube class | forced `false` | **stored as sent.** When `true`, a participant waits until the host admits them (§5.6). |
| Host room path | — | `/api/public/live-room/…` — crispr-api groups routes by audience, and the host has no login. |
| Audience | one batch | `audience_type=batch` with **one or more** ids in `batches` (already accepted by the validator). |
| Ending | `POST /{id}/end` sets `completed` | Same call, and it also closes the room for the host and every participant (§5.2 `ended_by`). |

The `LiveClassService` lines that forced `webinarMode = true` /
`askToJoin = false` for YouTube classes are gone.

### 1.1 Audience values the admin form sends

| Form choice | `audience_type` | `batches` | `participants_label` |
|---|---|---|---|
| Open for all | `unrestricted` | — | `Open for all` |
| All registered students | `all` | — | `All registered students` |
| Selected batches | `batch` | `[12, 15, …]` (≥ 1) | batch names, e.g. `NEET 2027 A, NEET 2027 B` or `NEET 2027 A + 3 more` |

### 1.2 Duration

The form sends both `duration_minutes` (5–480) and a matching `duration_label`
(`"1h 30m"`).

### 1.3 Privacy

The form labels the mode "YouTube Live (private)". The broadcast itself is
created **unlisted** (see scheduler contract §12.5 — a YouTube-private broadcast
needs a Google account grant per viewer). "Private" is delivered by only handing
`embed_url` to participants the room has admitted (§6).

---

## 2. New columns / tables

```sql
ALTER TABLE live_classes
  ADD host_token_hash   CHAR(64)   NULL,   -- sha256 of the link token
  ADD host_start_secret VARCHAR(255) NULL, -- encrypted 6-digit code (admin can read it back)
  ADD host_access_rotated_at TIMESTAMP NULL,
  ADD ended_by          VARCHAR(8) NULL;   -- 'host' | 'admin' | 'system'

CREATE TABLE live_class_participants (      -- one row per student per class
  id CHAR(26) PRIMARY KEY, live_class_id CHAR(26) NOT NULL, student_id BIGINT NOT NULL,
  state VARCHAR(12) NOT NULL,               -- waiting | admitted | denied | removed
  first_joined_at TIMESTAMP NULL, last_seen_at TIMESTAMP NULL, last_left_at TIMESTAMP NULL,
  duration_seconds INT NOT NULL DEFAULT 0, join_count INT NOT NULL DEFAULT 0,
  UNIQUE (live_class_id, student_id)
);
CREATE TABLE live_class_participant_sessions ( -- one row per continuous stay
  id BIGINT AUTO_INCREMENT PRIMARY KEY, participant_id CHAR(26) NOT NULL,
  joined_at TIMESTAMP NOT NULL, left_at TIMESTAMP NULL, INDEX (participant_id)
);
CREATE TABLE live_class_chat_messages (
  id CHAR(26) PRIMARY KEY, live_class_id CHAR(26) NOT NULL, seq BIGINT NOT NULL,
  sender_role VARCHAR(8) NOT NULL,          -- student | host
  sender_id BIGINT NULL, sender_name VARCHAR(160) NOT NULL, text VARCHAR(500) NOT NULL,
  status VARCHAR(8) NOT NULL,               -- visible | pending | removed
  sent_at TIMESTAMP NOT NULL, INDEX (live_class_id, seq)
);
CREATE TABLE live_class_activity_responses (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, activity_id CHAR(26) NOT NULL, student_id BIGINT NOT NULL,
  answers JSON NOT NULL,                    -- poll: [optionIndex]; quiz: [optionIndex per question]
  score INT NULL, responded_at TIMESTAMP NOT NULL, UNIQUE (activity_id, student_id)
);
ALTER TABLE live_class_activities ADD released_at TIMESTAMP NULL, ADD closes_at TIMESTAMP NULL, ADD closed_at TIMESTAMP NULL;
```

**As built:** columns are camelCase like the rest of the module; the token and
secret are stored encrypted (`hostToken`, `hostStartSecret`) with `hostTokenHash`
for comparison; host sessions are rows of `live_class_host_sessions`; durations
are not stored but summed from `live_class_participant_sessions` when the report
is read. Reactions are counted in `live_class_reactions`, one row per class,
type and 10-second bucket — no Redis needed, and `last_minute` is the buckets of
the last 60 seconds.

---

## 3. Admin — host access

`liveClass.edit`. Created automatically when the class is created.

| Method | Path | Notes |
|---|---|---|
| GET | `/admin/live-classes/{id}/host-access` | Current link and start secret. |
| POST | `/admin/live-classes/{id}/host-access/rotate` | New token **and** new secret; open host sessions are revoked. |

```json
{ "data": {
  "room_id": "01J8XR…",
  "host_url": "https://rooms.crisprlearning.com/?id=01J8XR…&token=9f2c…",
  "start_secret": "482913",
  "rotated_at": "2026-11-13T09:00:00Z"
} }
```

The token is 32+ random bytes, url-safe; only its hash is stored, so `host_url`
can be shown again only if the plain token is kept encrypted alongside — do
that (the admin needs to re-copy the link). `409 invalid_state_transition` for a
`completed` / `cancelled` class.

---

## 4. Admin — attendance report

`liveClass.view`.

`GET /admin/live-classes/{id}/attendance`

```json
{ "data": {
  "summary": {
    "class_started_at": "2026-11-13T10:00:00Z", "class_ended_at": "2026-11-13T11:28:00Z",
    "class_duration_seconds": 5280,
    "total_participants": 142, "peak_concurrent": 131, "average_duration_seconds": 4310
  },
  "rows": [ {
    "student_id": 8812, "name": "Aarav Menon", "batch_name": "NEET 2027 A",
    "first_joined_at": "2026-11-13T09:58:40Z", "last_left_at": "2026-11-13T11:28:00Z",
    "duration_seconds": 5180, "join_count": 2
  } ]
} }
```

- `duration_seconds` is the sum of the student's sessions, clipped to the class
  window (`started_at` … `ended_at`), not `last_left − first_joined`.
- While the class is live, `last_left_at` is `null` for a student who is still
  in, and durations run up to "now".
- Rows are returned in full (no pagination); sort by `name`.
- A scheduled class that has not started returns an empty `rows` and zero summary.

---

## 5. Host room API

Base `/api/public/live-room/{roomId}` — `roomId` is the live class id. No admin or
student login; the host proves who they are with the link token plus the start
secret.

### 5.1 Entering

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/host/preview?token=…` | link token | Just enough to greet the host: `{ title, host_name, status, scheduled_at, duration_minutes }`. |
| POST | `/host/session` | body `{ token, start_secret }` | Returns `{ session_token, expires_at, room }`. |

Errors: `401 invalid_host_link` (unknown / rotated token), `403
invalid_start_secret`, `410 room_closed` (class cancelled), `429
too_many_attempts` (5 wrong secrets per class per 10 min).

Every other host call carries `Authorization: Bearer <session_token>`. A
session lasts 12 hours or until host access is rotated;
`401 session_expired` sends the host back to the secret screen.

### 5.2 Room state (polled)

`GET /host/state?since={cursor}` — the host app calls this every 2 seconds.
`since` is the `cursor` of the previous response (omit on the first call).

```json
{ "data": {
  "cursor": 1841,
  "server_time": "2026-11-13T10:12:04Z",
  "room": {
    "id": "01J8XR…", "title": "Physics Revision", "host_name": "Vikram Singh",
    "status": "live", "ended_by": null,
    "scheduled_at": "…", "started_at": "…", "ended_at": null, "duration_minutes": 90,
    "participants_label": "NEET 2027 A + 1 more",
    "strict_moderation": true, "auto_feedback": true, "webinar_mode": false, "ask_to_join": true,
    "youtube": { "embed_url": "…", "watch_url": "…", "lifecycle_status": "live",
                 "rtmp_url": "rtmp://a.rtmp.youtube.com/live2", "stream_key": "abcd-…" }
  },
  "participants": {
    "online": 118, "total_joined": 131, "peak_concurrent": 124,
    "waiting": [ { "id": "01J…", "name": "Diya Nair", "batch_name": "NEET 2027 B", "requested_at": "…" } ],
    "list":    [ { "id": "01J…", "name": "Aarav Menon", "batch_name": "NEET 2027 A", "joined_at": "…", "online": true } ]
  },
  "chat": [ { "id": "01J…", "sender_role": "student", "sender_name": "Aarav Menon",
              "text": "Sir, can you repeat the last step?", "status": "visible", "sent_at": "…" } ],
  "reactions": {
    "totals":      { "thumbs_up": 212, "thumbs_down": 3, "clap": 88, "confused": 17, "heart": 140 },
    "last_minute": { "thumbs_up": 14,  "thumbs_down": 0, "clap": 6,  "confused": 9,  "heart": 2 }
  },
  "activities": [ {
    "id": "01J…", "type": "poll", "title": "Is the pace okay?", "status": "published",
    "duration_minutes": null, "released_at": "…", "closes_at": null, "closed_at": null,
    "payload": { "options": ["Too fast", "Just right", "Too slow"] },
    "results": { "responses": 96, "option_counts": [22, 61, 13] }
  } ]
} }
```

- `chat` holds only messages **created or changed** after `since` (a message
  approved or removed later comes back with its new `status`); the client merges
  by `id`. First call returns the latest 200.
- `participants.list` is everyone who has joined, capped at 500, online first.
- Quiz `results`: `{ responses, average_score, questions: [ { option_counts: [..4], correct_index } ] }`.
- `room.status` moving to `completed` (with `ended_by: "admin"` when the admin
  pressed **End Class**) is how the host app learns the class was terminated.

Polling keeps the first version deployable on plain PHP-FPM. When Reverb is
added, push the same object's parts on a private `live-room.{id}.host` channel
and keep this endpoint as the reconnect/resync path.

### 5.3 Lifecycle

| Method | Path | Notes |
|---|---|---|
| POST | `/host/start` | `scheduled → live`, sets `started_at`. Same effect as the admin's launch. Already `live` (instant class) → 200 no-op. |
| POST | `/host/end` | `live → completed`, `ended_by=host`. Closes every open activity, closes all participant sessions, and — when `auto_feedback` — marks the class so participants get the feedback prompt (§6). |

Both return `{ data: room }`.

### 5.4 Chat

| Method | Path | Notes |
|---|---|---|
| POST | `/host/chat` | `{ text }` (1–500 chars). Host messages are always `visible`. Allowed in webinar mode (it is the only chat there). |
| POST | `/host/chat/{messageId}/approve` | `pending → visible` (strict moderation). |
| DELETE | `/host/chat/{messageId}` | `→ removed`; participants drop it from view. |

### 5.5 Activities

| Method | Path | Notes |
|---|---|---|
| POST | `/host/activities/{activityId}/release` | `draft → published`, sets `released_at`; a quiz also gets `closes_at = now + duration_minutes` and closes itself then. Only one activity may be open: otherwise `409 activity_already_open`. Class must be `live`. |
| POST | `/host/activities/{activityId}/close` | `published → closed`. Results stay visible to the host. |

### 5.6 Ask to join

| Method | Path | Notes |
|---|---|---|
| POST | `/host/join-requests/{participantId}/admit` | `waiting → admitted`. |
| POST | `/host/join-requests/{participantId}/deny` | `waiting → denied`. |
| POST | `/host/join-requests/admit-all` | Admits everyone waiting. |

An admitted participant counts as in the room from their next heartbeat, so a
waiting student app should heartbeat every few seconds.

---

## 6. Participant API (student apps)

`jwt.auth`, base `/api/student/live-room/{roomId}`. The student must be in the
class audience (same check as `scheduled-live`).

| Method | Path | Notes |
|---|---|---|
| POST | `/join` | Opens a session. Returns `{ state: "admitted" \| "waiting", room, embed_url }` — `embed_url` only when admitted. With `ask_to_join` the first call returns `waiting`. |
| POST | `/heartbeat` | Every 20 s. Extends the session and returns the participant view of the state (chat since cursor, open activity, `state`, `room.status`). A session with no heartbeat for 60 s is closed at its last heartbeat. |
| POST | `/leave` | Closes the session now. |
| POST | `/chat` | `{ text }`. `403 chat_disabled` in webinar mode. With strict moderation the message is stored `pending` and is visible only to its sender until approved. 1 message / 2 s per student, 1 / 10 s under strict moderation. |
| POST | `/reactions` | `{ type }` — `thumbs_up \| thumbs_down \| clap \| confused \| heart`. Max 1 per second per student. |
| POST | `/activities/{activityId}/respond` | `{ answers: [..] }`, once per student, only while `published`. |

**Attendance** is exactly the session rows this API writes (§2, §4).

**Auto feedback:** when the class ends with `auto_feedback=true`, the heartbeat
response for every participant who was admitted at any point carries
`feedback: { type: "LIVE", live_class_id, required: false }`, and the student
app shows the feedback popup once (it submits through the existing feedback API
for a live class).

---

## 7. Permissions

| Endpoint group | Gate |
|---|---|
| §3 host access | `liveClass.edit` |
| §4 attendance | `liveClass.view` |
| §5 host room | host session token only (never an admin or student token) |
| §6 participant | `jwt.auth` + audience membership |

The host session exposes the RTMP URL and stream key of its own class only.
