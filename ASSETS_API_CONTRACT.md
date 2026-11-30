# Assets API Contract

Tools → Assets (`/assets`). Backend: crispr-api `app/Modules/Asset`, tests in
`tests/Feature/Asset`. All routes are under `/api/admin/asset` and need an admin
token (`X-Access-Token`).

Money is in **paise**, dates are **epoch seconds**. The Asset ID shown
everywhere (`A001`, `A002` … `A1000`) is `id` zero-padded to three digits;
`id` auto-increments and is never reused, even after an asset is deleted.

| Permission            | Allows                                                     |
| --------------------- | ---------------------------------------------------------- |
| `assets.view`         | list, detail, meta (also allowed with `assets.edit`)       |
| `assets.edit`         | add, edit, status, image upload                            |
| `assets.invoice.edit` | invoice upload / remove                                    |
| `assets.export`       | the Export button (the export itself is built in the browser) |

## Asset object

```json
{
  "id": 13, "assetCode": "A013",
  "name": "Demo Smart Board", "type": 3, "typeLabel": "Academic Materials",
  "brand": "BenQ", "serialNumber": "BQ-RM6503-11",
  "locationId": 7, "locationName": "Demo Assets - Kochi Center",
  "purchasedDate": 1773253800, "putToUseDate": 1774463400,
  "valueExclGst": 15000000, "gstAmount": 3000000,
  "totalInvoiceAmount": 18000000, "valueOriginal": 18000000, "valueAtPurchase": 18000000,
  "yearlyDepreciationPercentage": 15,
  "depreciatedValue": 16178279, "currentValue": 16178279, "currentValueIsManual": false,
  "vendorName": "BenQ Partner", "vendorGstin": "32AABCB9999C1Z3",
  "paymentMode": "bank_transfer", "paymentModeLabel": "Bank Transfer",
  "invoiceURL": null, "imageURL": null,
  "createdAt": 1773271800, "createdBy": "asset-demo-seeder", "createdByName": null,
  "lastModifiedAt": 1795755999, "lastUpdatedBy": "66599dd1-…", "lastUpdatedByName": "Amith CS",
  "status": 1, "active": true
}
```

- `type`: 1 Devices, 2 Furnitures, 3 Academic Materials, 4 Electricals, 5 Miscellaneous.
- `paymentMode`: `cash`, `upi`, `card`, `bank_transfer`, `cheque`, `emi`.
- `totalInvoiceAmount` = `valueExclGst + gstAmount`, recomputed by the server
  whenever either half changes. It is also `valueOriginal`, the snapshot
  depreciation runs from. Assets saved before the invoice split have
  `valueExclGst` / `gstAmount` = null.
- `depreciatedValue` = `max(0, original − original × % × years since putToUseDate)`
  (falls back to `purchasedDate` when `putToUseDate` is null; the original value
  when the percentage is 0).
- `currentValue` is the hand-typed value when `currentValueIsManual`, else
  `depreciatedValue`, worked out at read time.
- `createdByName` / `lastUpdatedByName` are filled on single-asset responses
  (add, update, status, detail); null in the list.

## GET /list

| Param | Meaning |
| --- | --- |
| `page`, `size` | 1-based page, 1–100 rows (default 1, 20) |
| `q` | name, brand, serial, vendor, or an Asset ID (`A013`, `a13`) |
| `ids` | comma-separated ids |
| `filterBy` | `all` (default), `active`, `inactive` (`disabled` still accepted) |
| `type` | 1–5 |
| `locationId` | location id |
| `purchasedFrom`, `purchasedTo` | invoice date range (inclusive) |
| `valueMin`, `valueMax` | paise |
| `valueBasis` | `invoice` (total invoice amount, default) or `current` (current value) |
| `sortBy` | `createdAt` (default), `id`, `name`, `type`, `brand`, `purchasedDate`, `putToUseDate`, `valueOriginal`, `currentValue` |
| `sortOrder` | `DESC` (default) or `ASC` |

```json
{ "success": true, "data": [Asset…],
  "pagination": { "total": 19, "size": 20, "currentPage": 1, "lastPage": 1 },
  "summary": { "count": 19, "active": 15, "inactive": 4, "invoiceTotal": 77903400, "currentTotal": 54533500 } }
```

`summary` covers every asset matching the filters, not only the page.

## GET /{id}

```json
{ "success": true, "data": {
  "asset": Asset,
  "history": [{ "id": 31, "event": "status_changed", "detail": { "from": 1, "to": 0 }, "at": 1795756000, "by": "…", "byName": "Amith CS" }],
  "invoices": [{ "url": "https://…/asset-invoices/…pdf", "fileName": "invoice-2.pdf", "uploadedAt": 1795756000, "uploadedByName": "Amith CS", "current": true }]
} }
```

History events (newest first): `created`, `updated` (`detail.fields`: labels
of the fields changed), `status_changed` (`from`, `to`), `invoice_uploaded`
(`url`, `fileName`, `replaced`), `invoice_removed` (`url`), `image_updated`
(`replaced`). `invoices` lists every uploaded version; the one attached now has
`current: true`.

## GET /meta

Types, payment modes and `imageMaxKb` (100) for the form.

## POST /add

```json
{ "name": "HP Laptop", "type": 1, "brand": "HP", "serialNumber": "SN-HP-2026-12345",
  "locationId": 4, "purchasedDate": 1764181800, "putToUseDate": 1764181800,
  "valueExclGst": 5000000, "gstAmount": 900000, "yearlyDepreciationPercentage": 10,
  "currentValueOverride": null, "vendorName": "Croma", "vendorGstin": "32ABCDE1234F1Z5",
  "paymentMode": "upi", "status": 1 }
```

Required: `name`, `type`, `locationId` (an active location), `purchasedDate`,
`putToUseDate` (not before `purchasedDate`), `valueExclGst`, `gstAmount` (may be
0), `vendorName`, `paymentMode`. Optional: `brand`, `serialNumber`,
`yearlyDepreciationPercentage` (0–100, empty = none), `currentValueOverride`
(null = calculated), `vendorGstin` (15-character GSTIN, upper-cased by the
server), `status` (default 1). → `201` with the asset.

A missing or inactive location answers `404 location_not_found`. Other errors are `422` with `error.fields`, e.g.
`error.fields.putToUseDate[0] = "Date put to use cannot be before the invoice date."`

## POST /update

`id` plus any subset of the add fields. The put-to-use check uses the stored
value of whichever date is not sent. Send `currentValueOverride: null` to go
back to the calculated value. → the asset.

## POST /status

`{ "id": 13, "status": 0 }` → the asset. Logged as `status_changed`.

## POST /upload-invoice (multipart)

`id`, `invoice` (PDF, ≤ 10 MB). Replaces the attached invoice; the earlier file
stays on storage and in `invoices`. → `{ id, invoiceURL }`.

## POST /remove-invoice

`{ "id": 13 }`: detaches the invoice and deletes that file from storage.

## POST /upload-image (multipart)

`id`, `image` (JPEG / PNG / WebP, ≤ 100 KB). The console compresses photos in
the browser to fit before sending; a larger file is refused with
`error.fields.image[0] = "Image must be ≤ 100 KB after compression."`. Replaces
and deletes the previous image. → `{ id, imageURL }`.

Uploads answer `503 storage_not_configured` when Bunny file storage
(`BUNNY_FILES_*`) is not set, as on a local machine.

## QR stickers (browser only)

The QR payload is the Asset ID text (`A013`). The detail drawer shows the code
and downloads a PNG or a one-sticker PDF; the list's **Generate QR PDF** builds
`Assets_QR_YYYY-MM-DD.pdf`: A4, 7 × 10 stickers of 1 inch × 1 inch each, QR on
top and the Asset ID under it, with faint cut guides. Built with `qrcode` +
`pdf-lib` (`src/lib/assetQr.js`).

## Demo data

```
php artisan db:seed --class=AssetDemoSeeder       # 2 locations, 15 "Demo …" assets
php artisan db:seed --class=AssetDemoResetSeeder  # removes them and anything kept at the demo locations
```
