# Phase 4d-4 report — operator picker, merge / unmerge, groups, group operator, Split Av (Review 2 = 4d-3 + 4d-4)

> **Status: implemented and verified; awaiting Review 2.** Nothing committed or pushed. 4d-5 not started.
> References: [phase-4d-4-plan.md](phase-4d-4-plan.md) (approved F1–F8 + safeguards), [phase-4d-3-report.md](phase-4d-3-report.md) (4d-3, included in Review 2).

## 1. Results

| Check | Result |
|---|---|
| `npm test` | **701 / 701 pass** — 688 before 4d-4 + 13 new (147 suites) |
| `npm run typecheck` | Clean |
| `npm run build` | Succeeds, **no warnings**; threshold unchanged. Board chunk 100.16 kB (27.72 kB gzip) |
| Browser (dev server, 5174) | All scenarios §3 pass; no console errors |
| Git | `feature` HEAD `e85ecda` = `origin/feature`; `development` `f9a072f`; 4d-3 + 4d-4 uncommitted |

## 2. What was built (plan §3) and how the safeguards are met

| Item | Implementation | Safeguard |
|---|---|---|
| Operator picker (D6, D10, F1–F3) | Opens from the card's operator line, the card menu, the WS drawer, and "Set operator for group…" on merged frames. Scope ("Applies to") and the **affected workstations with their current operators** are shown above the list. Search, "Present only" (default on, hidden absent count shown). Each candidate: trial-evaluated real edit → the engine's **new** errors and warnings (verbatim), predicted load (merged: the unit's F19 load), per-operation performance with source and samples. | (1) Ranked by **number of new errors** (not total), then engine predicted load (null last), then id — pre-existing errors don't affect ranking (tested). (2) A candidate with new errors (incl. absent → `OPERATOR_UNAVAILABLE`) shows **"Assign anyway"**, never a silent assign; assigning is one edit / one batch, undoable. |
| Group operator (D9, D10) | Whole group by default; "this WS only" shows the engine's merged-mismatch warning before assigning | (2) Scope always visible; batch over members = one undo step |
| Merge / unmerge (F4, F5) | Merge drawer: checkbox list of unmerged WS; preview: members, **current Av total** and **operators** ("stay as they are"), the engine's new findings, pointers to Split Av / group operator (not applied). Unmerge: frame button, immediate, undoable. | (3) Av, operators and assignments preserved (tested deep-equal); engine findings shown, never corrected |
| Split Av (D9, F7) | Frame button → table: assigned SMV (Σ OB SMV), **Av now**, **proposed Av** from the engine's `splitMergedAvailableMinutes(…, 60)`; equal-split note; what it resolves / introduces; "Apply split" = one batch of the changed members | (4) Engine helper; nothing changes before Apply; values stored exactly (Σ = 60 within 1e-9 → no false `MERGED_AV_NOT_60`) |
| Groups with part (F6) | Group drawer (from the WS drawer / card menu, or "Group…" in the bulk bar when ≥ 2 assigned chips of one WS are selected): section, ungrouped operations, name (kept as typed), part from the chosen operations' OB parts or none; existing groups with Ungroup; chip menu "Ungroup …" | (5) Only the approved optional `part` argument added to `groupOperations` (no undefined keys; schema v1 unchanged; calculations unchanged — tested) |
| Scroll lock (F8) | `useScrollLock` in the shared `Drawer` and `Dialog`: counter-based, restores the previous `body` overflow when the **last** overlay closes; idempotent release | (6) Nested drawer + dialog verified; never left locked |

No engine, optimizer, formula or schema change. `previewEdit` additionally returns warning-level differences and the trial evaluation (used by the picker and previews).

## 3. Browser scenarios verified

| # | Scenario | Result |
|---|---|---|
| 1 | Picker on WS2 (T-Shirt): open, search, present-only toggle, assign, undo | Focus on search; "51 shown · 9 absent hidden"; ranking: current, then clean candidates by predicted load (0.277, 0.280 …); absent operator → engine "not available" + "Assign anyway"; operator on WS4 → engine "assigned to more than one position" + "Assign anyway"; assign applied (announcement, focus back to the card, page unlocked); undo restores |
| 2 | Merged WS1 + WS3: "Set operator for group…" | Default whole group; affected list with current operators; both members set in one step; one undo restores; "this WS only" shows the engine mismatch warning on candidates |
| 3 | Merge WS2 + WS4 → Split Av → Apply → undo → Unmerge | Preview: total 120 "stay as they are", different operators, engine warnings (mismatch, 120 minutes), "not corrected automatically"; after merge Av 60 / 60 and each member's own operator kept; Split Av preview 60 → 26.67 / 33.33 (OB SMV 0.280 / 0.350) with resolved / new findings, nothing applied before Apply; Apply removed the Av warning, operators unchanged; undo → 60 / 60; Unmerge kept Av and operators |
| 4 | Groups: bulk-select ops 1 + 2 on WS1 → Group… (name " Front set ", part Front) → Ungroup from the chip menu → undo | Pre-ticked; part options "None, Front, Assembly" (from those ops only); chips show "group Front set · Front"; KPIs unchanged; ungroup and undo restore |
| 5 | Scroll lock: WS drawer → Remove dialog on top → cancel → close drawer | hidden → hidden (both) → hidden (drawer only) → restored; page scrolls again |
| 6 | Phone (375 px) and approved version | No operator buttons, Merge, frame actions, Remove; menus show Details / Support / Groups only; group drawer read-only; approved bytes unchanged |
| 7 | Regression 4d-3 / 4d-2 | Av edit, support add, D9 Confirm, add 2 WS; drag-and-drop, keyboard move (focus follows), typed unknown WS refused; all undone to a clean document |
| 8 | Regression 4c / 4b | Wizard Jacket → Open on board (picker available); storage self-test 7 / 7, no leftovers |
| 9 | 1024 light, 1440 dark with drawers open | No horizontal overflow; drawers 448 px; no console errors |

## 4. Fixes found during verification

| Found | Fix |
|---|---|
| Merged member cards showed the engine's **unit** operator, so after a merge a member looked as if its operator had been copied (the stored value was unchanged) | Each card shows the member's **own stored operator** (normalised with the engine's `normalizeOperator`); the merged frame header shows "Engine uses operator: …" plus the engine's mismatch warning |
| At phone width the board stayed editable after an in-place viewport change | Root cause verified: the background browser pane's viewport emulation did not deliver `resize` / media-query `change` events to the page (dispatching the event switches the board to read-only at once). Defensive improvement kept: `useMediaQuery` now also listens to window `resize` and supports the older `addListener` API. In earlier 4d-1 / 4d-3 checks the board remounted on navigation, so this did not show. |
| Split Av total was summed inside the React component | Moved into the tested helper (`proposedTotal`), keeping "no formulas in React" |

## 5. Known limitations

- Engine message texts still print some unrounded floats (Phase 1 text, unchanged).
- The picker evaluates the whole snapshot on opening (≈ 31 ms for 60 operators); a much larger pool would need lazy evaluation (plan F3 option B).
- Tablet touch: all 4d-4 actions are buttons / checkboxes (no drag-only path).

## 6. Files (uncommitted, 4d-4)

- New: `src/utils/line-balancing/board/{operatorCandidates,mergeActions}.ts`, `src/hooks/useScrollLock.ts`, `src/components/line-balancing/drawers/{OperatorPicker,MergeDrawer,GroupDrawer,SplitAvDrawer}.tsx`, tests `operatorsAndMerges.test.ts`, `scrollLock.test.ts`, `docs/phase-4/phase-4d-4-plan.md` (approved), this report.
- Modified: `utils/line-balancing/layoutEdits.ts` (group `part`), `utils/line-balancing/board/boardEdits.ts` (preview warnings + trial), `hooks/useMediaQuery.ts`, `components/line-balancing/board/{BoardInteraction,WorkstationCard,WorkstationGrid,OperationChip,BulkBar,WorkstationToolbar,Dialog}.tsx`, `components/line-balancing/drawers/{Drawer,WorkstationDrawer}.tsx`, `pages/line-balancing/LayoutBoard.tsx`.
- The 4d-3 files (see the 4d-3 report) are unchanged in behaviour; several were extended (card menu, drawer links, toolbar Merge…).

## 7. Remaining work after Review 2

| Step | Content | Gate |
|---|---|---|
| **4d-5** | Saved-layout AI Suggest (`/layouts/:id/suggest` in the shared editor state, worker, stale protection, apply as one undoable `replaceLayout`), schema v2 + first real migration (`suggestApplied` log kind, optional `techDetails`), technical-details fields (D1) | Plan → approval → implementation |
| **4d-6** | v3 parity walkthrough, accessibility and responsive pass, final 4d report | **Final 4d review** (commit) |
| **Phase 4e** | What-if drawer, charts (control charts, WS load, skill heat-map) | Scope → approval → implementation → review |
| **Phase 4f** | Review & approval screen (feasibility gate, approver sign-off), saved-layouts table, dashboard tiles | Scope → approval → implementation → review |
| **Phase 5** | Real NIDLE integration (APIs, IoT device validation, real data) | Not authorized |
