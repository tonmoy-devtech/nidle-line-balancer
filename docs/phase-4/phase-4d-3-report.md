# Phase 4d-3 report — workstation management, support, Manual SMV confirmation, settings

> **Status: implemented and verified; awaiting your go-ahead for 4d-4.** Nothing is committed (D17: the next commit point is Review 2, after 4d-3 + 4d-4).
> Reference: [phase-4d-3-plan.md](phase-4d-3-plan.md) (approved, E1–E7). Baseline `e85ecda`.

## 1. Results

| Check | Result |
|---|---|
| `npm test` | **688 / 688 pass**: 676 existing + 12 new (141 suites) |
| `npm run typecheck` | Clean |
| `npm run build` | Succeeds, **no warnings**; threshold unchanged. Board chunk 77.02 kB (21.92 kB gzip) |
| Browser (dev server, 5174) | Scenarios §3 pass; no console errors |
| Git | `feature` HEAD `e85ecda` = `origin/feature`; `development` `f9a072f` untouched; nothing committed |

## 2. What was built

| Plan item | Implementation |
|---|---|
| §3.1 Workstation details drawer | Machine type (master list + free text, E4), device, available minutes, explicit assigned minutes (empty = derived; the engine's value and source are shown), WS support minutes, Manual SMV per non-empty section (engine-applied value or the engine's reason), D9 confirm control, the engine's minute check, load and findings, "Remove workstation…" |
| §3.2 Support drawer | Usage notice (which typed values the engine reads, by the F7 inputs), WS support minutes with the engine budget, each supported op with minutes and pieces (the one in use marked) and the engine-allocated minutes, add (starts 0 / 0) / remove, inline support findings |
| §3.3 Add N / remove / renumber | Toolbar "Add workstations" (1–50, E6; optional machine; one batch, D7); remove: empty → removed directly, otherwise a dialog with the dry-run effects (E3); renumber drawer with Move up / down, a preview of every changed number, Apply as one edit (merges follow) |
| §3.4 D9 confirmation | Banner lists every pending review with **Confirm** and **Replace…** (opens the drawer focused on that section's M-SMV field); the same controls in the drawer (E7). **Closes the Review 1 limitation.** |
| §3.5 Settings drawer | Planned MP, target, Eff %, tolerance %, NPT % validated with the wizard rules (E2: invalid input shown and not applied), support mode (minutes / pieces; both values kept), the engine's settings warnings |
| §4 Input behaviour | `NumberField` / `TextField`: typed text kept, applied on Enter / blur (E1), invalid → "Nothing was changed", Escape reverts, pending input never overwritten, an unchanged value adds no undo step |
| Drawers (E5) | Own accessible drawer: focus moves to the first field (or the requested M-SMV field), Tab is trapped, Escape closes, focus returns to the opener; full width on phones; read-only on phones and approved versions |
| Card menu | "WS n actions" (⋯): Details…, Support…, Remove… (editable only); the "M-SMV to confirm" badge opens the drawer |

**Shared-code change (no behaviour change):** the 4c wizard's settings validation moved into `utils/line-balancing/fieldParsing.ts` (`checkSettingField`), now used by both the wizard and the board settings drawer; messages unchanged, all 4c tests pass unchanged. The shared parser additionally refuses `-0` (JSON cannot store it; previously such a wizard value would have been refused later at save).

No Phase 1–3, engine, optimizer, Phase 4b storage / edit / reducer or schema change.

## 3. Browser scenarios verified

| # | Scenario | Result |
|---|---|---|
| 1 | WS1 Av 45 → 75 via the details drawer; "abc"; Escape; undo × 2; redo | Card and drawer show the engine values; 75 → engine "exceed 60 per hour" warning; "abc" refused, typed text kept, stored value unchanged; Escape reverts; undo returns to the original 24 and a clean document; redo re-applies |
| 2 | Explicit assigned minutes 50, then empty | Card "Asgn (set) 50.00", drawer "engine uses 50.00 (explicit)"; empty → derived 60.00 |
| 3 | Support drawer: add op 1 (20 min); WS total 70; switch to pieces | Engine allocates 20.00; 70 → minute rule broken on the card ("support > available; … excess 10.00"), the constraint panel shows WS2 with excess 10.00; pieces switch keeps minutes 20 and WS total 70; pieces-mode usage notice correct |
| 4 | Manual SMV (D9): move op 4 out of WS5 (M-SMV 0.2) → Confirm from banner → undo → Replace… 0.12 from the drawer → save | Review raised (banner + card badge); Confirm clears it; undo restores it; Replace opens the drawer focused on the M-SMV field; the engine applies 0.12; stored change log `created → manualSmvReviewRaised → manualSmvReplaced`, no pending reviews |
| 5 | Add 51 (refused) / 3 SNLS; remove WS5 (dialog, cancel, confirm, undo); add + remove an empty WS; renumber WS7 up twice | WS9–11 added and removed by one undo; dialog lists "op 5 unassigned" and "M-SMV 0.12 no longer applies"; numbers of other WS unchanged; empty WS removed without a dialog; renumber preview "WS7 → WS5, WS5 → WS6, WS6 → WS7", merged frame follows (5, 7); undo restores |
| 6 | Settings: planned MP 2.5; NPT 100; MP 10; same value; Tab / Shift+Tab; Escape | 2.5 and 100 refused ("Nothing was changed", text kept, not dirty); MP 10 → CL 0.225 → 0.180; an identical value adds no undo step; focus trapped; Escape closes and returns focus to Settings |
| 7 | Approved version; phone (375 px) | No Add field, Renumber disabled, card menu without Remove, drawers "Read-only" with no inputs; approved bytes unchanged |
| 8 | 375 / 1024 / 1440 px, light and dark, drawers open | No horizontal page overflow (drawer 448 px on tablet / desktop, full width on phone); no console errors |
| 9 | Regression | 4c wizard (shared validation) refuses 2.5 with the same message and "Open on board" lands on the board; 4b storage self-test 7 / 7 |

## 4. Fix found during verification

| Found | Fix |
|---|---|
| Drawers opened with focus on the Close button | Focus goes to the first field in the drawer body (or the requested field) |

## 5. Known limitations

- Operator assignment, merge / unmerge, group operator, Split Av, groups with part are **4d-4** (operators show read-only on cards; merged frames show the engine's warnings).
- Engine message texts still print some unrounded floats (Phase 1 text, unchanged).
- The drawer does not lock page scrolling behind it on phones (the page underneath can scroll; the drawer itself is fixed and full-screen).

## 6. Files (uncommitted)

- New: `src/utils/line-balancing/fieldParsing.ts`, `src/utils/line-balancing/board/workstationActions.ts`, `src/components/line-balancing/drawers/{Drawer,WorkstationDrawer,SupportDrawer,SettingsDrawer,RenumberDrawer}.tsx`, `src/components/line-balancing/board/{NumberField,TextField,WorkstationToolbar,RemoveWorkstationDialog}.tsx`, `src/utils/line-balancing/tests/phase4d/workstationManagement.test.ts`, `docs/phase-4/phase-4d-3-plan.md` (approved), `docs/phase-4/phase-4d-3-report.md`.
- Modified: `src/utils/line-balancing/wizard/wizardState.ts` (uses the shared validation), `src/components/line-balancing/board/{BoardInteraction,WorkstationCard,EditorNotices,WorkstationGrid}.tsx`, `src/pages/line-balancing/LayoutBoard.tsx`.
