# Phase 4d — Review 1 report (4d-1 board foundation + 4d-2 core operation editing)

> **Status: awaiting Review 1.** Nothing is committed or pushed (D17). 4d-3 has not been started.
> Reference: [phase-4d-scope.md](phase-4d-scope.md) (approved; D1–D18).

## 1. Results

| Check | Result |
|---|---|
| `npm test` | **676 / 676 pass**: 658 existing + 18 new (134 suites) |
| `npm run typecheck` (`tsc -b`, strict) | Clean |
| `npm run build` | Succeeds, **no warnings** (threshold unchanged). Board chunk 50.31 kB (15.17 kB gzip); editor route 2.13 kB. |
| Browser (dev server, port 5174) | All scenarios in §4 pass; no console errors |
| Git | Branch `feature`, HEAD `8b0d269` = `origin/feature`; `origin/development` `f9a072f` (untouched); `nidle-react` working tree clean |

## 2. What was built

**4d-1, board foundation**
- **Parent route `/layouts/:id`** (`LayoutEditorRoute`) and **`LayoutEditorContext`** (D12):
  - it loads the version once and holds the 4b reducer (edits, 50-step undo / redo, dirty), the live engine evaluation and save state;
  - `board` and `suggest` are children, so unsaved state survives moving between them;
  - `/layouts/:id` redirects to `board`.
- **Board header:**
  - name with **rename (D18)**, an undoable reducer action saved through `saveDraft` (no new version; a blank name is refused, the text is kept as typed);
  - version, status, revision and origin;
  - Undo, Redo, Save (dirty •), and AI Suggest (a link to the 4d-5 route).
- **KPI strip:**
  - 18 KPIs from `evaluation.metrics.kpis`;
  - the feasibility badge, minute-violation / error / warning counts, and assigned / unassigned / invalid counts with the bottleneck ops;
  - null output KPIs show "—" plus the engine's reason (e.g. "the minute rule fails on WS8").
- **Workstation cards:**
  - operator, device, Av / Asgn (with "set" for explicit) / Sup / Total, and the **inline minute rule** (reasons + excess);
  - load and predicted load, over UCL / under LCL, a "M-SMV to confirm" badge;
  - assigned and support chips (effective SMV, allocated minutes, performance source, split and group badges);
  - this WS's engine errors and notes, and the empty-WS state.
- **Merged frames:** unit operator, Σ Av, F19 group load, the unit minute check and merge warnings (`MERGED_AV_NOT_60`, …).
- **OB table:** read-only OB (D2) + engine metrics (rate, workload, predicted workload, R.MAN, A.MAN, gap, status, unassigned / invalid allocation flags).
- **Constraint panel:** minute violations (entered values, total, excess), constraint errors, calculation errors, warnings, info. Each item moves focus to its WS card or OB row.
- **Approved version:**
  - read-only (no edit controls at all);
  - the **D7 difference banner** (`compareWithApproved`: changed fields + engine versions);
  - "Create a draft to edit" (`createDraftFrom`; `DRAFT_EXISTS` → "Open that draft").
- **Phone (< 768 px):** read-only board (no edit controls, no Undo / Redo / Save), with a notice.

**4d-2, core operation editing**
- **`batch` edit** (`layoutEdits.applyBatch`): sequential, all-or-nothing (a refused step names itself and nothing changes), effects concatenated (D9 effects included). It is one undo step.
- **Native drag-and-drop:**
  - chip → card = move; Ctrl / ⌘-drag = split;
  - OB row → card = assign / move (D4); a split op from the table opens a dialog asking which WS it leaves.
- **Drag-over engine preview (D5):** one trial evaluation per target change shows the new / resolved engine errors before the drop. Constraint-breaking moves are **allowed** and shown as errors (D3).
- **Keyboard alternative:**
  - focus a chip → Space / Enter picks up → arrow keys choose the WS (the preview follows) → Enter drops (Ctrl+Enter = split) → Escape cancels;
  - focus returns to the moved chip;
  - `aria-live` announcements, including the new engine errors.
- **Move-to menus** on every chip (move / split / unassign) and every OB row (assign / move / split). Arrow keys and Escape work; usable on touch.
- **Typed ASN / Sup WS lists** in the OB table:
  - strict parsing (invalid tokens and duplicates are errors);
  - **unknown WS numbers are refused**, with the list of existing ones, and the document is unchanged (D8);
  - valid lists become one batch;
  - Enter / blur commits, Escape reverts; the typed text is never overwritten while pending.
- **Bulk:** select chips and / or OB rows → "Move selected to…" or "Unassign selected", each one atomic batch.
- **Undo / redo:** buttons + Ctrl / ⌘+Z, Ctrl / ⌘+Shift+Z or Ctrl+Y (not while typing). Undo restores the complete content (layout, D9 reviews, change log, name).
- **Save:** Ctrl / ⌘+S or the button → `saveDraft` (saved / unchanged).
- **Conflict:**
  - an early "changed in another tab" banner (storage event);
  - on save, a dialog with "Save my version as a new layout" (copy + create), "Load the saved version" (after confirmation) or "Cancel";
  - nothing is overwritten.
- **Leave guard:** confirmation when leaving `/layouts/:id/*` with unsaved edits, plus `beforeunload`. Moving between board and suggest is not blocked.

## 3. Phase 4b changes (as listed in scope §17)

| Change | File |
|---|---|
| `batch` edit kind + `applyBatch` | `utils/line-balancing/layoutEdits.ts` |
| `rename` reducer action; `DocumentContent` includes `name`, so undo / redo restores it | `layoutDocumentReducer.ts`, `types/.../lineBalancingUi.types.ts` |
| `rename` in the hook | `hooks/useLayoutDocument.ts` |

No schema change (schema v2 is 4d-5). No engine, optimizer or service change.

## 4. Browser scenarios verified

| # | Scenario | Result |
|---|---|---|
| 1 | All-features layout (merged group, splits, explicit assigned minutes, minute violation): 18 KPI values and 8 cards (Av, assigned, support, total, load, minute-rule state) compared with an independent `evaluateDocument` of the stored document | All equal |
| 2 | Drag an OVL op onto an SNLS card | Preview named the engine's machine-type error before the drop; the move was applied (not blocked or corrected); the error shows on the card; "Not feasible"; dirty |
| 3 | Ctrl+Z / Ctrl+Y / Ctrl+Z | The exact saved state is restored (Save disabled again); redo re-applies |
| 4 | Keyboard: Space → → → Enter; Escape; Ctrl+Enter | Moved with an announcement + preview; Escape left it unchanged and refocused the chip; Ctrl+Enter added a split; focus followed the op; undo removed it |
| 5 | Move-to menu on a chip | Move applied; one undo restores |
| 6 | Typed ASN list with WS99 | Refused with the existing WS list; typed text kept; document unchanged (not dirty) |
| 7 | Typed valid ASN list, Escape, undo; Sup list add / remove | Applied as one step; Escape reverts the text; undo updates the cell; support added at 0 min and removed |
| 8 | OB-row drag of a split op | Dialog "From WS3 / From WS4 / Cancel", focus inside; the chosen move is applied |
| 9 | Bulk move (2 chips → WS8) and bulk unassign (2 OB rows) | One atomic step each; KPIs then show "Not computed: 2 operations are unassigned" |
| 10 | Rename: blank, valid, undo, redo, save | Blank refused; saved as the same version (`v1`, same id), revision 1 → 2, no new record |
| 11 | Second tab saves first | Banner in the first tab; save → conflict dialog; storage untouched; Cancel keeps edits; "Save my version as a new layout" creates a copy (origin `copy`) with no leave prompt; "Load the saved version" shows the other tab's revision, clean |
| 12 | Leave guard | Prompt on leaving with unsaved edits; board ↔ suggest keeps the dirty state |
| 13 | Approved version | No edit controls; a forced drop and Ctrl+S change nothing (bytes equal); "Create a draft to edit" → draft v2 (parent link); a second attempt → "Open that draft"; the D7 banner on a record with a different snapshot |
| 14 | 375 px (light), 1024 px (light), 1440 px (dark) | Phone read-only; tablet and desktop editable; no horizontal page overflow at any width; the OB table scrolls inside its container |
| 15 | Regression | The 4c wizard's "Open on board" lands on the editable board; the 4b storage self-test passes 7 / 7 |
| 16 | Console | No errors |

## 5. Fixes found during browser verification

| Found | Fix |
|---|---|
| Focus was lost after a keyboard drop (the chip moves to a new card) | Focus goes to the moved chip, else the target card |
| Escape's refocus used `requestAnimationFrame`, which doesn't run in a background window | Timer-based refocus |
| Typed list cell: after an error, a valid entry was reset to the old value (the cell depended on `focus` events, which browsers skip in an unfocused window) | The cell keeps a "pending typed text" flag and never overwrites pending input |
| Phone header showed disabled Undo / Redo / Save (scope §4.6 says hidden) | Hidden on phones |

## 6. Known limitations / notes for Review 1

- **Manual SMV reviews (D9).** Moves can raise a pending confirmation. The board shows the badge and a banner (which blocks AI Suggest and approval). The **confirm / replace controls are 4d-3**; until then, undo reverts the move.
- **Engine message text.** Some engine warning messages print unrounded floats (e.g. "0.3499999999999999 min is above UCL"). This text comes from the Phase 1 engine; it was not changed.
- **Tablets.** The constraint panel is placed below the cards under 1280 px (scope §4.6 mentioned a drawer). Touch devices use the Move-to menus; HTML5 drag-and-drop on touch is best-effort.
- **The AI Suggest button** links to `/layouts/:id/suggest`, which is still the placeholder (4d-5). It shares the editor state already.
- **Board-level tests.** React rendering is verified in the browser (no React test library, plan decision 7). The logic behind it (batch, rename, view models, drops, typed lists, bulk, previews) is unit-tested.

## 7. Changed files (uncommitted)

- **Modified:**
  - `src/router.tsx`;
  - `src/hooks/useLayoutDocument.ts`;
  - `src/types/pre-production/lineBalancingUi.types.ts`;
  - `src/utils/line-balancing/{kpiFormat,layoutDocumentReducer,layoutEdits}.ts`;
  - `src/pages/line-balancing/LayoutBoard.tsx`.
- **New:**
  - `src/contexts/LayoutEditorContext.tsx`;
  - `src/pages/line-balancing/LayoutEditorRoute.tsx`;
  - `src/hooks/{useMediaQuery,useBoardShortcuts}.ts`;
  - `src/utils/line-balancing/board/{boardSelectors,boardEdits}.ts`;
  - `src/components/line-balancing/board/{BoardInteraction,BoardHeader,KpiStrip,EditorNotices,WorkstationGrid,WorkstationCard,OperationChip,MoveToMenu,OBTable,AssignListCell,ConstraintPanel,BulkBar,Dialog,BoardDialogs}.tsx`;
  - `src/utils/line-balancing/tests/phase4d/boardCore.test.ts`;
  - `docs/phase-4/phase-4d-scope.md` (approved; status line updated), `docs/phase-4/phase-4d-review1-report.md`.

## 8. Remaining work (after approval of each gate)

- **4d-3:** workstation drawer (machine, device, Av, assigned, support minutes), add N WS (D7), remove / renumber, support drawer, Manual SMV confirm / replace (D9 UI), settings drawer.
- **4d-4:** operator picker (D6, D10), merge / unmerge, set operator for group, Split Av (D9), groups with part.
- **4d-5:** saved-layout AI Suggest (worker, `replaceLayout`, `optimizerInputFromDocument`), schema v2 + migration (`suggestApplied`, `techDetails`).
- **4d-6:** parity walkthrough, responsive / accessibility pass, final report.
