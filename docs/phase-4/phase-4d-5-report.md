# Phase 4d-5 report — saved-layout AI Suggest, schema v2 + first real migration, technical details

> **Status: implemented and verified; awaiting your review.** Nothing committed or pushed (the next commit point is the **final 4d review**, after 4d-6).
> Reference: [phase-4d-5-plan.md](phase-4d-5-plan.md) (approved as recommended, G1–G11). Baseline `fc6434a`.

## 1. Results

| Check | Result |
|---|---|
| `npm test` | **727 / 727 pass**: 701 before 4d-5 + 26 new (154 suites). 4 Phase 4b tests re-based (G10, §4) |
| `npm run typecheck` | Clean |
| `npm run build` | Succeeds, **no warnings**; threshold unchanged. SuggestResults chunk 11.61 kB (4.39 kB gzip); board chunk 97.93 kB |
| Browser (dev server, 5174) | Scenarios §3 pass; storage self-test **8 / 8** on real localStorage; no console errors |
| Git | `feature` HEAD `fc6434a` = `origin/feature`; `development` `f9a072f` untouched; nothing committed |

## 2. What was built

| Plan item | Implementation |
|---|---|
| §3 Schema v2 (G1) | `CURRENT_SCHEMA_VERSION = 2`; change-log kind `suggestApplied`; optional `Workstation.techDetails` (12 optional strings, strict, v3 keys incl. `bobinThread`). The factory creates v2 |
| §3 Migration v1 → v2 (G2) | `MIGRATION_V1_TO_V2` in the 4b registry: version bump only, result validated against v2. Approved v1 records are never rewritten. A migrated draft is written as v2 on its next **changed** save, after the 4b pre-migration backup of the exact v1 text; an identical save still writes nothing. An older (v1) app lists v2 records as unsupported and keeps them. Export keeps records as stored; import migrates on read |
| §4 Technical details (D1, G3, G4) | `setTechDetail` edit (one undo step per committed field; text stored exactly; `""` removes the field, then the empty object). "Technical details" section in the WS drawer (notes multi-line: Ctrl / Cmd + Enter or leaving applies); "Tech n" marker on the card opens the drawer. Read-only on phones and approved versions. No calculation reads it (tested) |
| §5.1 Input | `optimizerInputFromDocument`: the document's snapshot (OB, operators, machine inventory, helper types, performance, rules) + the editor's current settings, support mode minutes as in the wizard (4c D11); deep-copied; master data not re-read |
| §5.2 Blocks | `savedSuggestBlockers`: pending D9 reviews, settings the wizard rules reject (shared `checkSettingField`), no machine inventory (G8, never assumed unlimited), precedence errors (as in the wizard). The worker is not started |
| §5.3 Run / stale (D12) | The 4c `OptimizerClient` now lives in the shared editor context, so a run and its results survive board ↔ suggest. Input key = canonical JSON of the input: a settings or snapshot change marks results stale and disables Apply. Workstation edits after the run keep results valid but the Apply dialog says they are replaced too (G6) |
| §5.4 Apply (D13, D14, G7) | Card button "Apply to this draft…" → dialog with counts (workstations, merged groups, operation groups, Manual SMV values, technical details, support mode), undo note, G6 note. `replaceLayout` edit replaces workstations + merges, sets support mode minutes and the alternative's planned MP (H1); refuses a different OB; every discarded Manual SMV becomes a `manualSmvDropped` log entry; other losses are listed as notes; `suggestApplied` is logged. The reducer refuses it while D9 reviews are pending (also inside a batch). One Undo restores everything. Approved: refused. Phone: Apply disabled |
| §6 Self-test (G9) | New step "Schema v1 records migrate to v2; approved v1 records are never rewritten" on real storage (8 steps) |
| Shared code | `AlternativeCard` gets optional `actionLabel` / `targetSource` (4c wizard unchanged: "Open on board", "step 3"); `BoardHeader` gets `view="suggest"` (name, status, unsaved note, Board link); `TextField` gets `multiline` |

No engine, optimizer or formula change.

## 3. Browser scenarios verified

| # | Scenario | Result |
|---|---|---|
| 1 | Wizard T-Shirt / Line 03 (MP 12, target 100) → Open on board | Stored as **schema v2**; wizard card still "Open on board" |
| 2 | Technical details: WS1 RPM 4500, two-line notes, clear RPM, Undo | Marker "Tech 2" → "Tech 1" → "Tech 2"; notes kept with the line break; **KPIs identical** with details set |
| 3 | Unsaved edit → AI Suggest → Run → Board → AI Suggest (D12) | "Unsaved changes" shown; results in 118 ms; Max Output 187.5 pcs/hr predicted = board; results and edits kept across views |
| 4 | Board Settings NPT 0 → 5 → AI Suggest | "out of date" alert; Apply disabled on all cards; Cancel during a run → "Cancelled. No results were kept."; re-run → Min Manpower 126.5 pcs/hr (133.2 × 0.95) |
| 5 | WS3 needle size after the run → Apply Min Manpower | Dialog: "13 workstation(s) (with 1 merged group(s), technical details on 3 workstation(s)) … 9 workstation(s)", G6 note; applied → board 9 WS, MP 8, **126.5 / 120.0 / 80.0 % = card**; effects listed; one **Undo → board text and KPIs identical** to before; Redo; Save → revision 3, schema 2, log `created → suggestApplied` |
| 6 | D9: M-SMV 0.4 on WS2 (ops 1, 3), move op 1 away | Review raised; AI Suggest Run disabled with the D9 reason; existing results' Apply disabled with "Confirm or replace…"; undo × 2 → clean |
| 7 | Approved version (approved via the service) | Run and view allowed; Apply disabled ("approved … Create a draft"); approved bytes unchanged |
| 8 | Seeded v1 draft + v1 approved record | Draft: "read from schema v1"; rename + Save → stored v2, backup = exact original v1 text; approved v1: "read from schema v1", read-only, no re-evaluation difference; "Create a draft to edit" → v2 draft v2; approved v1 bytes unchanged throughout |
| 9 | Phone 375 px | Run allowed; Apply disabled ("needs a tablet or desktop"); no horizontal overflow |
| 10 | 1440 dark / 1024 light, dialog open, Compare tab | No horizontal overflow; dialog Escape → nothing applied, focus back to the card button, scroll unlocked; no console errors |
| 11 | Storage self-test (Engine check) | 8 / 8 including the migration step; app keys byte-identical; no leftovers |

Test data created in the browser was removed afterwards (storage back to the theme key only).

**Not re-exercised in the browser this round:** drag-and-drop, keyboard move, operator picker, merge / Split Av (4d-2 / 4d-4). Their code is unchanged apart from the card marker and the drawer section, and their unit tests pass. They are part of the 4d-6 parity walkthrough.

## 4. Deviations, findings and test changes

| Item | Detail |
|---|---|
| **Min Manpower alternatives can carry another planned MP** (finding → H1) | When Min Manpower's N-search finds the layout, the optimizer stores the alternative with `plannedMP = N` (Phase 3). **H1 decided: option B.** Apply also sets planned MP to the alternative's, stated in the dialog ("Planned MP becomes 12 (was 18)") and as an effect, undone by the same step. The board then equals the card (tested: identical engine evaluation) |
| Plan §5.1 test wording | "Deep-equal to the wizard input's result for every wizard-created document" holds when the document's settings equal the wizard's. A Min Manpower document can store another planned MP, so its input uses that, as "the editor's current settings" requires. Tests: the snapshot equals the wizard input for every style × alternative (and for alternative, manual and override wizard documents); the job result is deep-equal for the documents with the wizard's settings |
| G10 re-basing (4 tests in `phase4b/migrations.test.ts`) | The synthetic "next version" codec moved from "v1 + 1" to `CURRENT_SCHEMA_VERSION + 1`, with the real migrations kept in its chain. Every assertion is unchanged except that literal versions became `CURRENT` / `NEXT` |
| Self-test count | `storageSelfTest.test.ts` expects 8 steps (was 7) because of the new G9 step; every step must still pass |

## 5. Decision

**H1: option B approved.** Apply replaces workstations, merged groups, support mode (minutes) and planned MP (when the alternative's differs); every other setting, the OB and the stored data are kept.

## 6. Known limitations

- Engine message texts still print some unrounded floats (Phase 1 text, unchanged).
- The suggest page has no Undo / Save (they are on the board, one click away); after Apply it opens the board.
- A v1 → v2 migrated draft stays v1 in storage until a save that changes something (by design: an identical save writes nothing).

## 7. Files (uncommitted)

- New: `src/utils/line-balancing/techDetails.ts`, `src/utils/line-balancing/board/savedSuggest.ts`, tests `phase4d/schemaV2.test.ts` (9), `phase4d/savedSuggest.test.ts` (17), `docs/phase-4/phase-4d-5-plan.md` (approved), this report.
- Modified:
  - schema / storage: `types/pre-production/{lineBalancingUi,lineBalancing}.types.ts`, `schemas/line-balancing/layoutDocument.schema.ts`, `services/line-balancing/storage/{migrations,storageSelfTest}.ts`, `utils/line-balancing/layoutDocumentFactory.ts`;
  - edits: `utils/line-balancing/{layoutEdits,layoutDocumentReducer}.ts`;
  - UI: `pages/line-balancing/SuggestResults.tsx` (placeholder replaced), `contexts/LayoutEditorContext.tsx`, `components/line-balancing/board/{BoardHeader,TextField,WorkstationCard}.tsx`, `components/line-balancing/drawers/WorkstationDrawer.tsx`, `components/line-balancing/suggest/AlternativeCard.tsx`, `components/line-balancing/StorageSelfTestPanel.tsx` (text);
  - other: `utils/app/navigation.ts` (description);
  - tests: `phase4b/{migrations,storageSelfTest}.test.ts` (§4).

## 8. Remaining work

| Step | Content | Gate |
|---|---|---|
| **4d-6** | v3 parity walkthrough (incl. the scenarios not re-run in §3), accessibility and responsive pass, final 4d report | **Final 4d review** (commit) |
| **Phase 4e** | What-if drawer, charts | Scope → approval → implementation → review |
| **Phase 4f** | Review & approval screen, saved-layouts table, dashboard tiles | Scope → approval → implementation → review |
| **Phase 5** | NIDLE integration | Not authorized |
