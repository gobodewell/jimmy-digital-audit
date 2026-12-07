# Prospect report — design brief

For whoever designs the prospect-facing audit report. Skeleton:
`assets/report-doc-prospect.js`. Everything visual is in `PALETTE` and `LAYOUT`
at the top of that file; everything below reads the audit.

Render a draft to look at:

```js
const { renderReport } = require('./render.js');
const pdf = await renderReport(reportData, { template: 'prospect', draft: true });
```

`draft: true` is required until the disclosure clears compliance.

---

## 1. This is a different document, not a restyle

The existing GrowthLine report footers every page with:

> For financial professional use only. Not for use with the public.

A prospect running their own audit **is** the public, so that document cannot
be given to them at any price. The prospect footer is a placeholder
(`DRAFT — disclosure pending compliance review`) and the template refuses to
render as final until Cetera compliance supplies the real line. Do not write
one that looks plausible.

## 2. Hard constraints

Rendered by **pdfmake**, not a browser. It is not CSS.

| | |
|---|---|
| Page | US Letter portrait, 612 × 792 pt. Points, not pixels. |
| Layout | Stacks, `columns`, and `table`. No flexbox, no grid, no absolute positioning except `absolutePosition`. |
| Fonts | Only what is embedded: **Display** = Gelasio (serif), **Body** = Arimo (sans). Each has regular + bold. Adding a face means adding a TTF to `assets/report-assets.js`. |
| Images | JPEG and PNG as data URIs; SVG via an `{ svg: '<svg…' }` node. No WebP, no CSS filters, no gradients except as a supplied image. |
| Colour | Flat fills and strokes. No blend modes, no shadows, no rounded corners on tables. |
| Length | 5 pages today: cover, priorities, three category scorecards. Content grows — a scorecard runs 12–15 rows and must reflow, so nothing can be positioned by hand except on the cover. |

Brand tokens in use: purple `#37006E`, magenta `#87006E`, gold `#FFC864`.

## 3. The three states — the one rule that cannot bend

Every check is **pass**, **fail**, or **unknown**. A design that offers only a
tick and a cross forces an unmeasured check to be drawn as a failure, and the
whole audit is built on not doing that.

`unknown` means the audit could not see the answer, and `item.note` says why
("the homepage returned a Cloudflare challenge"). **A prospect report has more
of these than an internal one**: the browser extension that reads a
Cloudflare-fronted site needs a person at a keyboard, and a prospect run has
nobody. Showing them honestly, with the reason, is the credibility of the
document — not a flaw to design around.

## 4. The data

Real values from a live run. Field names are fixed by what the app measures.

### Top level
| Field | Example |
|---|---|
| `firm` | `Archstone Financial` |
| `url` | `https://www.archstonefinancial.net` |
| `reviewed` | `10/02/2026` |
| `summary` | one paragraph, written from the results only |
| `preparedBy` | `Jimmy Hampton` |
| `kpiPassed` | `26 of 40` |
| `needWork` | `14 items` |
| `aeoPassed` | `12 of 19` |
| `failedCount` | `14` |
| `ptsAvailable` | `+8 pts` |
| `projected` / `projectedBand` | `94` / `Strong` |

### `scores`
`overall` 86 · `band` "On track" · `v` 84 · `w` 85 · `s` 90 · `passed` 26 ·
`total` 40 · `aeoPassed` 12 · `aeoTotal` 19 · `floor` 60 · `prior` (null, or a
previous score) · `detail.{v,w,s}` with `name, weight, score, raw, max, passed,
total, aeoPassed, aeoTotal, adj, adjReason, band`.

Scores run **60–100**, not 0–100. 60 is the floor, so a gauge drawn from zero
misrepresents every result. Bands: Critical / Needs work / On track / Strong.

### `actions` — page 2, up to 5
`title`, `q` (the check), `why` (approved copy), `pts`, `cat`, `effort`
(Low/Medium/High effort), `aeo` (bool).

**Only checks with approved wording appear here.** A failed check whose copy is
not yet approved is deliberately absent. Page 2 may be short or empty — and
"nothing failed" must look different from "wording not ready". Never fill the
gap with generated text.

### `sections` — three, one page each
`name`, `weight` (0.4 / 0.35 / 0.25), `score`, `band`, `passed`, `total`,
`blurb`, `intro`, `legend`, plus:

- **`tiles`** — 4 per section: `{ label, value, unit, good, ok }`.
  `value` is often `null` (not measured) and `ok` is `true`/`false`/`null`.
  A null must read as "not measured", never as zero.
- **`groups`** — 2 per section, each `{ name, items }`;
  `items` are `{ state, q, aeo, note }`. 12–15 items per section.

## 5. What the design has to carry

1. A score a prospect understands in five seconds, on a 60–100 scale
2. The three states, visibly distinct, with room for a reason under an unknown
3. Page 2 readable as "do these first", short or empty without looking broken
4. 12–15 check rows per page that stay scannable
5. Tiles that show a missing measurement honestly
6. Room in the footer for a disclosure nobody has written yet — assume it is
   longer than the current one

## 6. Open

- **Disclosure** — with compliance. Blocks shipping, not designing.
- **Measured-only, or teaser plus reviewed PDF** — if the 9 Claude-judgement
  checks are dropped for prospects, the three sections lose rows and page 2
  shortens. Design for the fuller version; it degrades gracefully.
