# Pilot Portal Design System

This is how the Pilot Portal should look and behave. The tokens live in `src/styles/tokens.css`. The shared patterns that every page repeats (page header, data table, focus ring, summary tiles) live in `src/styles/system.css`. Both load from `src/main.jsx`: tokens first, the system layer last.

**Principle.** The portal is a working tool used all day by a small staff. Data comes first and chrome stays quiet. There is one obvious primary action per screen. Colour carries meaning, not decoration.

---

## 1. Colour

### Brand

| Token | Value | Use |
|---|---|---|
| `--brand` | `#006073` | Links, active nav, selected states, secondary buttons' text, focus ring |
| `--brand-deep` | `#004954` | Hover and pressed state on brand fills |
| `--brand-50` | `#eef6f7` | Active nav item, selected row, page-header icon tile |
| `--brand-100` | `#d9eaed` | Icon tile border, subtle brand fills |
| `--brand-200` | `#b3d4da` | Brand borders |
| `--accent` | `#ffb706` | The single primary action of a page (amber button with `--accent-ink` text). Never use it for decoration. |
| `--accent-hover` / `--accent-ink` | `#f0aa00` / `#00404d` | Hover state, and text on amber |

### Neutrals

| Token | Value | Use |
|---|---|---|
| `--bg` | `#f4f7f8` | App canvas |
| `--panel` | `#ffffff` | Cards, tables, dialogs |
| `--surface-sunken` | `#f6f9fa` | Wells, read-only fields |
| `--ink` | `#16353c` | Primary text, page titles |
| `--ink-2` | `#33525a` | Table cell text, form values |
| `--muted` | `#59757b` | Labels, supporting text, table head |
| `--subtle` | `#8aa0a6` | Placeholders, disabled text, sort icons |
| `--line` | `#d7e5e8` | Control borders |
| `--line-soft` | `#e6eef0` | Card borders, row dividers, header rule |

**Use only this grey scale.** Do not add Bootstrap (`#6c757d`, `#dee2e6`) or Tailwind (`#64748b`, `#e2e8f0`) greys: the code scan found three grey scales mixed together.

### Semantic status

Each status has a text colour, a background and a border. The text colour on its own background passes WCAG AA.

| Meaning | Text | Background | Border | Examples |
|---|---|---|---|---|
| Success | `--success` `#15803d` | `--success-bg` | `--success-line` | Paid, Active, Present, Approved |
| Warning | `--warning` `#a15c07` | `--warning-bg` | `--warning-line` | Pending, Partial, Due soon, Draft |
| Danger | `--danger` `#b42318` | `--danger-bg` | `--danger-line` | Overdue, Failed, Rejected, destructive actions |
| Info | `--info` `#0b65a0` | `--info-bg` | `--info-line` | Online, In progress, informational banners |
| Neutral | `--neutral` `#4f666c` | `--neutral-bg` | `--neutral-line` | Inactive, Cancelled, Not linked |

**Rules**

- Status always has a text label as well as colour: a pill with a word, or a dot with a word. Colour alone is never the signal.
- The same status word uses the same colour on every page. For example, "Pending" is warning everywhere, never info on one page and warning on another.
- Do not use purple, pink or cyan decorative gradients. Icon tiles use the soft tint of the matching semantic colour.

## 2. Typography

The typeface is Source Sans Pro, served locally (`--font-sans`). For IDs and codes, use `--font-mono` or the body face with `font-variant-numeric: tabular-nums`.

| Role | Token | Size / weight | Notes |
|---|---|---|---|
| Page title | `--text-title` | 22px / 700, −0.01em | One per page. Matches the sidebar label exactly. |
| Section heading (card, panel) | `--text-section` | 16px / 600 | |
| Body, inputs, table cells | `--text-body` | 14px / 400 | Line height 1.5 |
| Dense cells, labels, pills | `--text-label` | 13px / 600 for labels | |
| Table head, metadata, helper text | `--text-caption` | 12px / 600 uppercase +0.04em for table heads; otherwise 400 | |
| Display | `--text-display` | 28px | Home greeting only |

Do not use half-pixel sizes (12.5px, 13.5px). Numbers in tables are right-aligned and use tabular figures.

## 3. Spacing, radius, elevation

| Group | Tokens |
|---|---|
| **Spacing** (4px grid) | `--space-1` 4 · `--space-2` 8 · `--space-3` 12 · `--space-4` 16 · `--space-5` 20 · `--space-6` 24 · `--space-8` 32 · `--space-10` 40 |
| **Radius** | `--radius-sm` 6 (inputs, buttons) · `--radius-md` 8 (cards, tables, menus) · `--radius-lg` 12 (dialogs, drawers) · `--radius-pill` (status pills, avatars) |
| **Elevation** | `--shadow-xs` (tables, cards at rest) · `--shadow-sm` (raised cards) · `--shadow-md` (menus, popovers) · `--shadow-lg` (dialogs, drawers) |

Usage:

- Page padding is `--content-padding` (28px) on desktop and 16px on phones.
- Gaps between sections are 24px; gaps inside a card are 12–16px.
- Cards at rest get a 1px `--line-soft` border plus `--shadow-xs`; do not stack heavy shadows.
- Do not lift cards on hover unless the whole card is clickable.

## 4. Layout

```
┌ Sidebar 272px (rail 72px) ┬ Content (padding 28px) ─────────────────────────┐
│ Logo · Search ⌘K          │ [icon] Page title                [Secondary] [Primary] │
│ Pinned                    │        One-line purpose                         │
│ Group ▸ (accordion)       │ ─────────────────────────────────────────────── │
│                           │ Summary tiles (≤4, each filters the list)       │
│                           │ Search · 2–3 filters · More filters (n)         │
│                           │ Table                                           │
│ Profile                   │ Pagination                                      │
└───────────────────────────┴─────────────────────────────────────────────────┘
```

**Sidebar**

- It is an accordion: entering a section opens that group and folds the rest.
- It can be collapsed to the 72px icon rail; the choice is saved per user.

**Page header**

- Use `.page-header-section` with `.page-header-title-group` and `.page-header-icon-box`.
- Layout: the teal gradient banner from `dataTable.css`. Icon tile, white title and a one-line purpose on the left; actions on the right. Do not restyle it per page.
- At most one amber primary button. Secondary actions are white bordered buttons, or a ⋯ menu for three or more rarely used actions.
- Do not hide the page's main action inside the ⋯ menu.

**Detail pages**

- Use a back link (← Batches) above the title until breadcrumbs exist.
- Put a summary strip of key facts first, then tabs.

## 5. Components

| Component | Standard | Notes |
|---|---|---|
| **Button** | `legacy-btn` + `-primary` (teal), `-default` (white bordered), `-danger`, `-small`. The page's main action is `page-action-button` (amber). | Height 36–40px, radius 6. Verb-first labels ("Create batch", "Export leads"). Do not add new button families. |
| **Icon button** | 32–36px square, with `aria-label` describing the action ("Row actions", "Close"). | Every icon-only button needs a name. |
| **Row actions** | Three-dot (kebab) button in the last column, its options in a menu. Use `ActionMenu` (`src/components/ActionMenu.jsx`). | Every table, in pages, drawers and dialogs, even with one action. No loose buttons, icons or links in that column. Its heading is blank (`<th aria-label="Actions" />`), and it stays pinned at the right edge when the table scrolls sideways, so wrap a wide table in an `overflow-x: auto` box; rows with nothing to do show the reason or nothing. |
| **Money** | Amounts through `formatMoney`, a field's unit through `currencySymbol()` (`src/lib/money.js`). For an icon use `ti-receipt` (drawn with the institute's currency symbol), `ti-money` or `ti-wallet`. | The currency is Settings → Localisation, INR until changed. Never type a symbol (₹, $) in a page or use an icon that has one drawn in. |
| **Input / Select** | `<Select>` for single choice; `<MultiSelectDropdown>` for multi; native date input for dates. | Visible label above the field. Required fields marked with "*" plus `aria-required`. Helper text in `--text-caption --muted`. The inline error sits under the field in `--danger`. |
| **Search** | `.search-wrapper` + `.search-input` with a leading icon and `aria-label`. | Debounced. Clear (×) button when filled. Do not reuse `.search-input` for non-search fields. |
| **Search** | Always `SearchBar` (`src/components/SearchBar.jsx`): magnifier on the left, text, a cross on the right once something is typed. | A search is not a filter: it never brings up the filter bar's Clear or adds to a filter count, and Clear leaves it alone. Under an empty list use `NoMatches`, which clears the one that found nothing. |
| **Filters** | Search plus at most 2 filters inline, then `MoreFilters` (`src/components/MoreFilters.jsx`): a popup with the rest, a count of the ones applied on its button, and "Clear All". A page with 3 filters or fewer shows them all and has no popup. | Remember filters per user (preferences store). |
| **Phone number** | Always `PhoneField` (`src/components/PhoneField.jsx`): flag and calling code, then the national number, in one box. Never a plain input, and no per-page styling. | A new country needs its code in `COUNTRY_CODES` (`src/lib/phone.js`) and its flag in `CountryFlag.jsx`. |
| **Table** | `.data-table-page .students-table`: dark teal head with white uppercase labels (`dataTable.css`), ⋮ row menu in the last column. | First column is the record's name, linked to its detail page. Numbers right-aligned. Status as a pill. Avoid more than 8 columns; move detail into the drawer. Wide tables scroll inside their container, never the page. |
| **Status pill** | Semantic colours above, 12px/600, pill radius, word always present. | |
| **Summary tile** | At most 4. Number at 22–24px/700, label 12px `--muted`, tinted icon tile. Use `SummaryTiles` / `SummaryTile` (`src/components/SummaryTile.jsx`). | A tile should be a filter shortcut (click filters the list, selected tile outlined), not decoration. |
| **Empty state** | Icon, one-sentence reason, one action ("Create the first batch"). Distinguish "no data yet" from "no results for these filters" (offer "Clear filters"). | |
| **Failed to load** | The same block with `role="alert"`: red icon, "Could not load …", the reason, and **Retry**. Never show a failed load as an empty list, and show "—" for a figure that could not be read, not 0. | `components/StateBlock.jsx` (`error`, `onRetry`); styles in `system.css` §4, which also covers the older class names |
| **Loading** | Skeleton rows in the table (existing `.thead-loading` shimmer); tiles shimmer too: `loading` on `SummaryTiles`, `tilesLoading(loading)` on any other row, `TileSkeletons` where the row is not there yet. A failed load shows "—", never a shimmer or a 0. | Never blank the whole page. |
| **Error** | Inline banner in the region that failed (`--danger-bg`), with Retry. Toast only for the result of a user action. | |
| **Dialog** | `legacy-modal-*` for confirmations and short forms (≤ 6 fields); `confirmDialog()` for yes/no. | Escape closes. Focus moves into the dialog and should return to the trigger (see the Tracker for the focus-trap work). Destructive confirm buttons are red and name the action ("Delete batch"). |
| **Drawer** | `.is-drawer` (`drawer.css`), right side, `drawer-wide` / `drawer-xl` variants. | Use it for create and edit forms longer than 6 fields and for record detail from a list (master-detail), so the list keeps its scroll and filters. |
| **Toast** | `useToast()`; success 4s, error until dismissed. | Title plus one sentence. Errors say what to do next. |
| **Tabs** | The tabs under a page header are the underlined tabs of Support: `.section-tabs` (`sectionTabs.css`, loaded on every page), each with an icon where it has one and a count in the label where useful ("Open Tickets 29"). Use `.section-tabs-row` when controls or a note sit on the same line. | One look on every page; do not restyle it per page. Status pills (`rf-tabs`) only as a filter below another row of tabs. |
| **Tooltip** | `title` for truncated text; the sidebar rail uses the portal tooltip. | |
| **Pagination** | "Showing 1–20 of 519", rows-per-page 20/50/100, Prev/Next plus page numbers. | Extract one component (four copies exist). |

## 6. Interaction patterns

- **Primary flow per page:** find (search and filter), then act from the row (⋮ or row click opens a drawer), then confirm and get feedback (toast plus the row updates in place).
- **Destructive actions** always go through `confirmDialog({ danger: true })`, with the record name in the message. Prefer reversible actions (Deactivate) to delete.
- **Unsaved changes:** forms register with `leaveGuard`. Save stays disabled until something changes, and a "No changes to save" hint shows (as in Settings).
- **Idempotent writes:** the SPA sends an `Idempotency-Key`. Disable the submit button while the request is in flight (`useSubmitOnce`).
- **Keyboard:**
  - ⌘K / Ctrl K opens Spotlight.
  - Escape closes the topmost dialog or drawer.
  - Every control is reachable with Tab and shows the focus ring (`system.css` §1).
- **Motion:** 120–180ms with `--ease-standard`. No hover jumps. Drawers slide; nothing else animates.

## 7. Responsive behaviour

The portal is designed for desktop only. Design and check every screen at 1440px and at 1280px (the smallest supported laptop width). Tablet and phone layouts are not a target; do not add rules for them.

| Width | Behaviour |
|---|---|
| ≥ 1440 | Full layout. |
| 1280–1439 | Full layout; tables should fit by hiding low-value columns, otherwise they scroll in their container. Summary tiles must not cut off their values. |

## 8. Accessibility checklist for any new screen

- [ ] One page title that matches the sidebar label (an `h1` once the shared `PageHeader` exists).
- [ ] Every input has a visible label or `aria-label`; every icon button has `aria-label`.
- [ ] Status uses text, not only colour.
- [ ] Contrast: body text ≥ 4.5:1; use `--muted` or darker for supporting text, never `--subtle` for information.
- [ ] Works with the keyboard alone: Tab order, focus ring, Escape closes, Enter submits.
- [ ] Loading, empty and error states are present and distinct.

## Themes (light and dark)

The console has a light and a dark theme (profile menu → Light / Dark / Auto; `src/lib/theme.js`, applied before first paint by `public/theme-init.js` as `<html data-theme>`). Every colour in `src/` reads a token from `src/styles/tokens.css`, which holds the light values in `:root` and the dark overrides in `:root[data-theme="dark"]`. When writing CSS:

- **Surfaces and borders** use a "paper" token (`--panel`, `--panel-soft`, `--surface-sunken`, `--bg`, `--line`, `--*-bg`, `--*-line`). They are light in the light theme and dark in the dark one.
- **Text, icons and outlines** use an "ink" token (`--ink`, `--ink-2`, `--muted`, `--brand-ink`, `--danger`, `--success`, `--warning`, `--info`).
- **Solid fills with white text** use a fill token that does not change (`--brand`, `--brand-deep`, `--accent`, `--danger-fill`, `--success-fill`, `--ink-fill`). So brand-teal text is `--brand-ink` and a brand button's background is `--brand`; a red badge's background is `--danger-fill`, not `--danger`.
- **Hover and selected washes**: `rgba(var(--tint-brand), 0.08)` or `rgba(var(--tint-ink), 0.06)`; a veil over content: `rgba(var(--panel-rgb), 0.75)`.
- **Colours that come from data** (a role's badge colour, a status record's `{ color, bg }`): wrap them with `themedInk()` / `themedPaper()` from `src/lib/theme.js`.
- **Stored content with its own colours** (an email preview, an ID card): put `data-theme="light"` on its container; inside it the tokens have their light values.
- Do not type a hex colour for text or a surface: it will be right in one theme only. White text on a fill (`#fff`) and shadows are the exceptions.

