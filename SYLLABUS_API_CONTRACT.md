# Syllabus API

Backs the admin **Syllabus** wizard (`/syllabus`). Implemented in crispr-api,
Course module: `AdminSyllabusController` + `SyllabusStructureService`, stored in
the `syllabus` table (`label` = name, `syllabus` = the JSON tree).
If the API can't be reached, the page falls back to the bundled
`SYLLABUS_FIXED.json` and only offers a JSON download.

Auth: `X-Access-Token` (admin). Reading needs `courses.view`, saving needs
`courses.edit` (SUPER_ADMIN passes both). Successes are `{ "data": … }`; errors
are `{ "success": false, "error": { code, message, fields? }, …extra }`.

## Tree shape

```json
{ "segment": 1, "name": "Plus One", "modules": [
  { "id": 1, "moduleName": "Biology", "chapters": [
    { "id": 1, "chapterNumber": "1", "title": "The Living World" } ] } ] }
```

- Array order is display order. The server sets `chapterNumber` to each
  chapter's 1-based position within its module and trims every name.
- `segment` is unique in the syllabus, a module `id` is unique within its
  segment, and a chapter `id` is unique across the whole syllabus.
- Bundles address a chapter by the key `segment_module_chapter`
  (`enableConfig`, `chapter_config`). Class notes use the chapter `id` alone
  (`class_notes.chapterId`). The FE never renumbers a chapter: new chapters
  take ids above the current max.

## `GET /api/admin/syllabus/list`

```json
{ "data": [ { "id": 1, "code": "", "name": "IAT 2026 - Complete Syllabus", "type": "IAT",
              "segments": 2, "modules": 8, "chapters": 107, "bundles": 7, "lastUpdatedAt": 1760000000 } ] }
```

## `GET /api/admin/syllabus/{id}`

```json
{ "data": {
  "id": 1, "code": "", "name": "…", "type": "IAT", "lastUpdatedAt": 1760000000,
  "syllabus": [ …tree… ],
  "usage": { "bundles": 7, "chapters": {
    "45": { "enabledInBundles": 2, "bundlesWithContent": 1, "classNotes": 3 } } }
} }
```

`usage.chapters` lists only the chapters that something uses. `404 not_found`
if the syllabus doesn't exist.

## `POST /api/admin/syllabus` (courses.edit)

Body: `{ "code": "NEET_2027", "name": "NEET 2027", "type": "NEET", "copyFromId": 1 }`.
`copyFromId` is optional. Without it the syllabus starts empty (`syllabus: []`).
With it, the new syllabus starts with that syllabus's tree, ids and all, but
none of its usage. Fill it in or change it with PUT.

Answers `201` with the new syllabus, in the same shape as GET.

| Status | `error.code` | When |
|--------|--------------|------|
| 422 | `validation_error` | code, name or type missing or too long (80/100/80), or the code has characters other than letters, digits, `-` and `_` |
| 409 | `syllabus_code_exists` | the code is already used, deleted rows included |
| 404 | `not_found` | `copyFromId` doesn't exist |

## `PUT /api/admin/syllabus/{id}`

Body: `{ "name": "…", "syllabus": [ …tree… ], "lastUpdatedAt": 1760000000 }`.
`lastUpdatedAt` is optional. Send the value you loaded, and the save is
refused if someone else saved in between. The code and type can't be changed.

Answers `200` with the saved syllabus, in the same shape as GET. Every bundle on
the syllabus has its `enableConfig` brought in step: new chapters are added
switched off (so they can be switched on), and removed ones are dropped.

| Status | `error.code` | When |
|--------|--------------|------|
| 422 | `validation_error` | missing or blank names/titles, or duplicate ids (`error.fields`) |
| 409 | `syllabus_changed` | `lastUpdatedAt` doesn't match the stored one |
| 409 | `chapter_in_use` | a removed **or moved** chapter is switched on in a bundle or has chapter content, or a removed chapter has class notes. The top-level `chapters` field lists each one: `{ key, chapterId, title, moved, enabledInBundles, bundlesWithContent, classNotes }` |
| 404 | `not_found` | no such syllabus |
