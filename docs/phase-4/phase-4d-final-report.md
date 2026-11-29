# Phase 4d final report (4d-5 + 4d-6), final 4d review

> **Status: ready for the final 4d review.** Nothing committed. After approval, 4d-5 and 4d-6 are committed together on `feature` (D17).
> Details: [phase-4d-5-report.md](phase-4d-5-report.md) (saved-layout AI Suggest, schema v2, technical details; H1 = option B). Earlier steps: Review 1 (`e85ecda`), Review 2 (`fc6434a`).

## 1. Results

| Check | Result |
|---|---|
| `npm test` | 727 / 727 pass |
| `npm run typecheck` | Clean |
| `npm run build` | Succeeds, no warnings |
| Browser | Walkthrough §3, accessibility §4 and responsive §5 pass; no console errors; test data removed |
| Git | `feature` HEAD `fc6434a` = `origin/feature`; `development` `f9a072f` untouched |

## 2. v3 parity checklist (scope §14)

| # | v3 capability | Status |
|---|---|---|
| 1 | Start from breakdown (one op per WS / blank) | ✅ wizard manual start (4c) |
| 2 | Copy from another layout | Service exists; UI in **4f** |
| 3 | Top bar settings + totals | ✅ Settings drawer + KPI strip |
| 4 | Typed ASN / Sup WS lists | ✅ OB table (no auto-create, no silent renumber) |
| 5 | Assign ops from the card | ✅ drag-and-drop, keyboard, "Move to…" |
| 6 | Support setup (minutes / pieces) | ✅ Support drawer |
| 7 | Group / ungroup (name, part) | ✅ Group drawer |
| 8 | Merge / unmerge | ✅ explicit; Split Av separate (D9) |
| 9 | One operator per merged group | ✅ "Set operator for group…" |
| 10 | Operator search | ✅ engine-ranked picker |
| 11 | IoT device id | ✅ text; validation against NIDLE is **Phase 5** |
| 12 | M-SMV per section | ✅ with D9 confirmation |
| 13 | Technical details (12 fields) | ✅ 4d-5 (schema v2) |
| 14 | Add N workstations | ✅ 1–50, one undo step |
| 15 | Delete WS | ✅ dialog with effects, undoable |
| 16 | Renumber | ✅ explicit Renumber drawer |
| 17 | Machine type per WS | ✅ mismatch allowed with an engine error (D3) |
| 18 | Remove operations (bulk) | ✅ bulk unassign (OB is not changed) |
| 19 | Edit the OB | Not in 4d (D2, OB read-only) |
| 20 | Control charts | **4e** |
| 21 | Save | ✅ versions, conflict handling, approved read-only |
| 22 | WS load / A.MAN / R.MAN | ✅ audited engine values |

## 3. 4d-6 walkthrough (Jacket, 22 WS)

The scenarios not re-run in 4d-5, all on the board:

| Scenario | Result |
|---|---|
| Keyboard move: Space → arrow → Enter / Escape | ✅ after the fix below; announced with the engine's new errors; focus follows the chip; Escape returns focus |
| Mouse drag-and-drop | ✅ allowed with engine errors (D3), announced; undo restores |
| Operator picker | ✅ focus on search, ranked by new errors then predicted load, Escape returns focus |
| Merge + Split Av | ✅ preview keeps Av and operators; Split Av proposal 25.71 / 34.29 = 60, resolves the "120 minutes" finding; undo × 2 → clean |
| Group, add N, remove, renumber | Unchanged since their 4d-3 / 4d-4 browser checks; unit tests pass |

**Fix found:** with the keyboard, picking up an operation started the target at WS1, so the first → jumped to WS2. It now starts on the operation's own workstation (`BoardInteraction.tsx`, 3 lines).

## 4. Accessibility pass (scope §20)

An automated scan in the browser looked for unnamed controls, duplicate ids, broken `aria-*` references and table headers. It covered the board, all 7 drawers (details, support, groups, operator, settings, renumber, merge), the AI Suggest page and the Apply dialog:

- **0 problems** (board: 271 controls).
- One h1 per page; the OB table has 16 headers.
- Drawers and dialogs trap focus, close on Escape, return focus and restore page scrolling.
- Invalid inputs carry `aria-invalid` + `aria-describedby`.
- Status is never colour-only: badges and engine text show it.

**Deviation:** cards show errors as text and badges rather than `aria-invalid` (not a valid attribute on an article). Accepted for the mockup.

## 5. Responsive pass

At 375, 768, 1024 and 1440 px, on the board, the drawers and AI Suggest, in light and dark:

- No horizontal overflow.
- Phone: read-only board; AI Suggest viewable, Apply disabled.
- Tablet: fully editable.

## 6. Files in the final 4d commit

- 4d-5 files: see the 4d-5 report §7.
- 4d-6: `components/line-balancing/board/BoardInteraction.tsx` (keyboard start), this report.

## 7. Remaining

| Step | Content |
|---|---|
| **Phase 4e** | What-if drawer, charts (kept small) |
| **Phase 4f** | Review & approval screen, saved-layouts table, dashboard tiles (kept small) |
| **Phase 5** | NIDLE integration (not authorized) |
