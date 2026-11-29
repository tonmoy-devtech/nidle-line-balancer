# Phase 4d-5 — Saved-layout AI Suggest, schema v2 + first real migration, technical details (implementation plan for review)

> **Status: APPROVED as recommended (G1–G11).** Implemented; see [phase-4d-5-report.md](phase-4d-5-report.md). Amended at review (H1 = option B): Apply also takes the alternative's planned MP.
> Parent scope: [phase-4d-scope.md](phase-4d-scope.md) §12 (saved-layout AI Suggest), §13, §17 (Phase 4b changes), §24 step 4d-5; approved decisions **D1** (technical details via schema v2), **D12** (board and suggest share unsaved editor state), **D13** (apply = one atomic, undoable replacement), **D14** (`suggestApplied` persisted via schema v2), **D9** (Manual SMV confirmation blocks AI Suggest), 4c **D11** (AI Suggest layouts use minutes support mode).
> Baseline: `feature` at `fc6434a` (4d-1 … 4d-4 committed). The **final 4d review** follows 4d-5 **and** 4d-6.

---

## 1. Objective

1. Make `/layouts/:id/suggest` a working AI Suggest page for a **saved layout**, inside the shared editor state, using the existing Web Worker and optimizer, with stale protection, and applying a chosen alternative to the draft as **one undoable step** that is recorded in the change history.
2. Introduce **schema v2** with the **first real migration** (v1 → v2), keeping every v1 record readable and every approved record byte-identical.
3. Add the 12 v3 **technical-detail** fields per workstation (no effect on any calculation).

## 2. Audit (verified at `fc6434a`)

| Need | Existing | Gap |
|---|---|---|
| Route + shared state | `/layouts/:id` parent with `LayoutEditorProvider` (D12); `suggest` child renders the 4a placeholder `SuggestResults` | The page |
| Worker / results UI | `useOptimizerWorker`, `OptimizerClient` (progress, cancel, watchdog, stale key, D9 blockers), `runOptimizerJob` (= `generateAlternatives`), `AlternativeCard`, `ComparisonTable`, `ExplanationList`, `OptimizerProgress`, `minManpowerTarget` | `AlternativeCard` action label is fixed ("Open on board") → make the label a prop |
| Optimizer input | Wizard builds it from master data (`optimizerInputForStyle` + overrides); the document stores the same data as its snapshot (`layout.ob`, `layout.performance`, `context.operators`, `context.machineInventory`, `context.helperMachineTypes`, `rules`) | `optimizerInputFromDocument(doc)` (pure) |
| Apply | — | New `replaceLayout` edit (D13) |
| Change log | Kinds fixed by schema v1 (`created … manualSmvDropped`) | `suggestApplied` needs schema v2 (D14) |
| Schema / codec | Schema v1 (`schemaVersion: z.literal(1)`, strict); codec registry `migrations: []`; 4b mechanics tested with synthetic registries: migrate on read, approved never rewritten, pre-migration backup when a migrated draft is saved, newer schema → "unsupported", index cache tied to the schema version | Real v2 schema + v1→v2 migration |
| Technical details | v3 `TechnicalDetails`: 12 optional **strings** — `method, pressureFoot, feedDog, needlePlate, needleSize, needlePoint, needleThread, bobinThread, directIssuePcs, pieceFlow, rpm, notes` (v3 key spelling kept) | Optional `Workstation.techDetails` (schema v2) + one edit + drawer section |
| Tests tied to v1 | The 4b repository-level migration tests build a synthetic "app v2" on top of the real v1 schema (`migrations.test.ts` §C4/C6/C7) | Re-express relative to `CURRENT_SCHEMA_VERSION` (synthetic **current + 1**), assertions unchanged (G10) |

## 3. Schema v2 and the first real migration (do first: §5 depends on it)

**v2 = v1 + two optional additions** (a strict superset; no field removed, renamed or reinterpreted):

| Addition | Definition |
|---|---|
| Change-log kind | `"suggestApplied"` |
| Workstation field | `techDetails?: { method?, pressureFoot?, feedDog?, needlePlate?, needleSize?, needlePoint?, needleThread?, bobinThread?, directIssuePcs?, pieceFlow?, rpm?, notes? }` — each an optional string; strict object (unknown keys rejected) |

**Migration v1 → v2** (`migrations.ts` registry, the 4b mechanism):
- `migrate(record)` = the same record with `schemaVersion: 2` — nothing else changes (every v1 document is already a valid v2 document); the result is validated against the v2 schema.
- **Read:** v1 records load in memory as v2, flagged "read from schema v1" (board header already shows this).
- **Approved v1 records are never rewritten** (4b rule): stored bytes stay v1; migrated in memory on every read; approval snapshot and the D7 comparison unchanged.
- **Drafts:** written as v2 on their next save; the original v1 text is copied first to `nlb.backup.premigration.<versionId>` (4b).
- **Backups:** export records exactly as stored (v1 or v2); import runs the same migration.
- **Downgrade safety:** an older app (v1) that meets a v2 record lists it as "unsupported" and keeps it (4b rule); the index cache rebuilds on version change (4b I1).
- **Constants:** `CURRENT_SCHEMA_VERSION = 2`; `LayoutDocument.schemaVersion: 2`; factory creates v2.

## 4. Technical details (D1)

- WS details drawer → new **Technical details** section: 12 text fields (v3 labels), `notes` multi-line. Read-only on phones and approved versions.
- New pure edit `setTechDetail(wsId, key, text)`: stores the text **exactly as typed**; an empty text removes that key (G3), and an empty `techDetails` object is removed; one undo step per committed field (Enter / blur, 4d-3 field rules).
- **No calculation impact** (the engine does not read it — tested: evaluation identical with and without details).
- Card shows a small "tech details" marker when any field is set.

## 5. Saved-layout AI Suggest (`/layouts/:id/suggest`)

### 5.1 Input
`optimizerInputFromDocument(doc)` (pure): `ob = layout.ob`, `operators = context.operators`, `machineSkills / operationHistory = layout.performance`, `machineInventory = context.machineInventory`, `helperMachineTypes = context.helperMachineTypes`, `settings = the editor's current settings` (including unsaved changes), `rules = doc.rules`. **Master data is not re-read** (4b D2 snapshot). Test: for every wizard-created document (all 5 styles × 3 alternatives, and manual starts) the job result from this input is **deep-equal** to the job result from the wizard's original input.

### 5.2 Blocks (shown with reasons; worker never started)
- Pending D9 Manual SMV reviews (`suggestBlockers`, passed to the client — existing 4c path).
- Settings that the wizard rules reject (E2 — e.g. a fractional planned MP in an imported record).
- No machine inventory in the snapshot (`null`, imported data) — G8.
- Phone: results viewable, Run allowed, **Apply** disabled. Approved version: results viewable, Apply disabled with "Create a draft to edit" (G5).

### 5.3 Run, results, staleness
- The page reuses the 4c panel: progress per objective, Cancel, watchdog, error states, the three cards, comparison, explanations, D10 derived-target note.
- **Input key** = canonical JSON of the input: changing settings (here or on the board, same editor state) marks results **stale** and disables Apply (4c rule).
- The page also records the editor content key at run time; if the **workstations changed after the run** (settings unchanged), Apply stays allowed but the confirmation says so explicitly (G6).

### 5.4 Apply (D13, D14)
- Card button **"Apply to this draft…"** → confirmation dialog:
  - "Replaces the current N workstations (M merged groups, K operation groups, J Manual SMV values) with the alternative's P workstations; support mode becomes minutes" (counts from the current document);
  - "Your current layout stays in undo history; nothing is saved until you save";
  - "Includes changes made after this run" when applicable (G6).
- New edit **`replaceLayout`** `{ objective, label, workstations, mergeConfigs }`:
  - replaces `workstations` and `mergeConfigs`, sets `settings.supportMode = "minutes"`; everything else (`ob`, other settings, `performance`, `availableOperatorIds`) is untouched;
  - **refused** if the alternative's `ob` differs from the document's (guard against a result computed for other data), or if D9 reviews are pending at apply time (G7);
  - effects: a `suggestApplied` effect (objective, label, before / after counts) + the support-mode note when it changes.
- Reducer: the `suggestApplied` effect writes a **`suggestApplied` change-log entry** (D14). One undo step restores the complete previous content (layout, reviews, change log, name).
- After applying: navigate to the board with an announcement; the document is dirty until saved.

## 6. Storage self-test (real browser) — new step (G9)
"Schema v1 record migrates": write a v1 record (a valid document with `schemaVersion: 1`) under the self-test prefix → listed as migrated → loads deep-equal (except the version) → saving writes v2 and the pre-migration backup holds the original v1 bytes → an approved v1 record is never rewritten → cleanup. The existing 7 steps keep passing.

## 7. Files (proposed)

| File | Change |
|---|---|
| `types/pre-production/lineBalancingUi.types.ts` | `CURRENT_SCHEMA_VERSION = 2`, `schemaVersion: 2`, `"suggestApplied"` kind |
| `types/pre-production/lineBalancing.types.ts` | Optional `TechnicalDetails` + `Workstation.techDetails?` (engine ignores it) |
| `schemas/line-balancing/layoutDocument.schema.ts` | v2 schema (literal 2, new kind, strict `techDetails`); type-equivalence check kept |
| `services/line-balancing/storage/migrations.ts` | Registry `[{ from: 1, to: 2 }]` |
| `utils/line-balancing/layoutDocumentFactory.ts` | Creates v2 |
| `utils/line-balancing/layoutEdits.ts` | `setTechDetail`, `replaceLayout` |
| `utils/line-balancing/layoutDocumentReducer.ts` | `suggestApplied` effect → change-log entry |
| `utils/line-balancing/board/savedSuggest.ts` | `optimizerInputFromDocument`, block reasons, apply summary counts |
| `pages/line-balancing/SuggestResults.tsx` | The page (reusing the 4c suggest components) |
| `components/line-balancing/suggest/AlternativeCard.tsx` | Action label / description as props (4c behaviour unchanged) |
| `components/line-balancing/drawers/WorkstationDrawer.tsx`, `board/WorkstationCard.tsx` | Technical details section / marker |
| `services/line-balancing/storage/storageSelfTest.ts` | Migration step (G9) |
| `utils/app/navigation.ts` | `suggest` route phase marker stays 4d; description unchanged |
| Tests | `phase4d/schemaV2.test.ts`, `phase4d/savedSuggest.test.ts`; `phase4b/migrations.test.ts` re-based (G10) |

## 8. Tests

- **Migration (real registry):** every 4b fixture written as v1 → reads as v2, flagged migrated, deep-equal apart from `schemaVersion`; approved v1 bytes unchanged after list / get / createDraftFrom / export / self-test; saving a migrated draft writes v2 + pre-migration backup with the exact v1 text; v2 schema rejects unknown `techDetails` keys and non-string values; a v2 record read by a v1 codec → "unsupported" (kept); export → import across versions round-trips; index rebuilt on version change.
- **Re-based 4b tests (G10):** the synthetic "next version" tests now use `CURRENT_SCHEMA_VERSION + 1`; every original assertion kept.
- **Tech details:** stored as typed; empty removes the key / object; no `undefined` keys; undo / redo; evaluation identical with and without details; approved / phone read-only.
- **Saved suggest:** input from document → job result deep-equal to the wizard input's result (all styles, both origins); blocks (D9, invalid settings, null inventory) never start a worker; stale on settings change (shared editor state); `replaceLayout` replaces exactly workstations + mergeConfigs + supportMode, leaves the rest deep-equal, refuses a different OB and pending reviews; one undo step restores the complete content; `suggestApplied` log entry written and saved; approved / phone Apply disabled.
- **Regression:** all 701 existing tests (with G10 re-basing); "no formulas in React" scan.

## 9. Browser verification

1. Board → AI Suggest (unsaved edits present) → run → board → back: results and edits kept (D12); edit settings → stale; Cancel; Run again.
2. Apply → dialog counts → board shows the alternative; Undo returns the exact previous layout; Redo; Save → change log has `suggestApplied`.
3. D9 pending review → Run blocked with reason; confirm → unblocked.
4. Approved version and phone → Apply disabled; results viewable.
5. A v1 record (seeded) → "read from schema v1"; save → v2 + backup; approved v1 bytes unchanged; storage self-test 8 / 8.
6. Technical details: set, clear, undo, approved read-only; calculations unchanged.
7. Regression: 4c wizard, 4d-1…4 scenarios (DnD, keyboard, drawers, picker, merge, Split Av), backup export / import; 375 / 1024 / 1440, light / dark; no console errors.

## 10. Acceptance criteria

1. Saved-layout AI Suggest runs in the worker from the document snapshot and the editor's current settings; blocks shown; stale results cannot be applied.
2. Apply = one undoable `replaceLayout`, recorded as `suggestApplied`, never touching approved versions; unsaved edits are never discarded silently.
3. Schema v2 + v1→v2 migration: every v1 record readable; approved v1 records byte-identical; pre-migration backups; older-app safety; self-test includes the migration.
4. Technical details stored exactly, no calculation impact.
5. Tests (existing re-based without weakening + new), type-check, build without warnings, browser checks pass; then 4d-6, then the final 4d review.

## 11. Decisions for your approval

| # | Question | Options | Recommendation | Implications |
|---|---|---|---|---|
| **G1** | Schema v2 contents | **A.** Only `suggestApplied` + optional `techDetails` (12 optional strings, v3 keys incl. `bobinThread`). **B.** Also other fields. | **A** | Minimal superset; keeps v3 key names for the Phase 5 adapter |
| **G2** | Migration form | **A.** Identity v1→v2 (version bump only), validated; approved never rewritten; drafts rewritten on save with backup. **B.** Eager rewrite of all stored records on upgrade. | **A** | B would rewrite approved bytes — forbidden |
| **G3** | Clearing a technical-detail field | **A.** Remove the key (and the empty object). **B.** Store `""`. **C.** Store `null` (v3). | **A** | No empty noise; absence = "not set"; explicit user action |
| **G4** | Technical-details editing | **A.** One `setTechDetail` edit per committed field (one undo step each). **B.** A form saved as a whole. | **A** | Same field behaviour as 4d-3 |
| **G5** | AI Suggest on an approved version | **A.** Run and view; Apply disabled ("Create a draft to edit"). **B.** Hide the page. | **A** | Useful comparison; never modifies approved data |
| **G6** | Workstations edited after the run (settings unchanged) | **A.** Apply allowed; the dialog states that post-run changes are replaced too (undoable). **B.** Require a new run. | **A** | The result is valid for the unchanged input; nothing is discarded silently |
| **G7** | D9 reviews raised after the run | Apply refused until confirmed (re-checked at apply) | **Refuse** | Consistent with approved D9 |
| **G8** | Snapshot without machine inventory (imported) | **A.** AI Suggest refused with the reason. **B.** Treat as unlimited. | **A** | B would invent an assumption |
| **G9** | Real-browser self-test | Add the v1→v2 migration step | **Add** | Verifies the first real migration on real storage |
| **G10** | 4b synthetic-migration tests built on "real v1 + 1" | Re-base on `CURRENT_SCHEMA_VERSION + 1`, assertions unchanged | **Re-base** | Required by the version bump; not a weakening — reported in the 4d-5 report |
| **G11** | Order inside 4d-5 | Schema v2 + migration + tech details first, then saved-layout AI Suggest | **As stated** | `suggestApplied` needs v2 |

## 12. Out of scope

4d-6 (parity walkthrough, accessibility / responsive pass, final 4d report); attendance or master-data refresh into a layout; what-if and charts (4e); approval UI, saved-layouts table, dashboard (4f); any engine, optimizer or formula change; NIDLE integration (Phase 5); `nidle-react`.
