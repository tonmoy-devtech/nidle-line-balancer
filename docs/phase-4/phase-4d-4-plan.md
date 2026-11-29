# Phase 4d-4 — Operator picker, merge / unmerge, groups, group operator, Split Av (implementation plan for review)

> **Status: approved (F1–F8 as recommended).** Implementation safeguards set at approval: rank by **new** errors introduced (not total), keep the engine's findings and performance sources verbatim; never assign an absent operator silently (explicit "Assign anyway" when the engine reports new errors); keep the scope visible; merge / unmerge preserve every member's Av and operator; Split Av uses the engine helper, previews current vs proposed, no rounding or automatic split; only the optional group `part` argument is added; scroll lock restores the previous state and is nested-safe. Stops for Review 2 (4d-3 + 4d-4); no commit before approval.
> Parent scope: [phase-4d-scope.md](phase-4d-scope.md) §8 (operators), §10 (groups and merging), §13 (undo), §24 step 4d-4; approved decisions **D6** (engine-trial ranking), **D9** (explicit Split Av / group operator; merge never changes Av or operators), **D10** (this WS / whole group, affected WS shown before confirming), **D3** (allowed + engine errors), **D15** (notable events only).
> Baseline: `feature` at `e85ecda`; the 4d-3 work is implemented and uncommitted (it is committed with 4d-4 at Review 2).

---

## 1. Objective

Complete the board's people-and-structure editing: choose operators with the engine as the judge, merge and unmerge workstations, group operations (with part), give a merged group one operator, and split a merged group's available minutes — every action **explicit, previewed where it touches several workstations, one undo step, and never silently copying operators, redistributing minutes or changing assignments**.

## 2. Audit (verified at `e85ecda` + 4d-3 working tree)

| Need | Existing | Gap |
|---|---|---|
| Set / remove operator | `setOperator(ws, id)`; `""` = unstaffed | — |
| Whole-group operator | `batch` of `setOperator` (4d-2) | — |
| Merge / unmerge | `mergeWorkstations(wsIds)` (≥ 2 distinct, existing, not already merged; Av and operators untouched, effect note); `unmergeWorkstations(wsId)` (Av untouched) | — |
| Group / ungroup | `groupOperations(ws, section, seqs, groupName?)`, `ungroupOperations` | **Optional `part` argument** (approved in scope §17; `WSGroup.part` already exists in schema v1 — no schema change) |
| Split Av | Engine `splitMergedAvailableMinutes(memberSmvs, 60)` (exact v3 split by assigned-SMV ratio; equal split when no member has SMV; Σ = 60 without rounding) + `batch` of `setAvailableMinutes` | A tested pure helper building member assigned SMV (Σ OB SMV of each member's assigned operations — the v3 definition named in scope §10) |
| Operator judging | Engine findings: `SKILL_BELOW_THRESHOLD`, `TRAINING_REQUIRED_UNQUALIFIED`, `OPERATOR_UNAVAILABLE`, `DUPLICATE_OPERATOR` (errors); `MERGED_OPERATOR_MISMATCH` (warning); `UNSTAFFED_POSITION`, `MISSING_SKILL_DATA` (info); per-allocation `performance` (value, source, samples); WS / unit `predictedLoad` | Trial-evaluation helper (`previewEdit` from 4d-2 already returns new / resolved errors; extend to warnings) |
| Merged-Av check | `MERGED_AV_NOT_60` with tolerance `EPSILON = 1e-9` | Verified: exact float splits deviate from 60 by ≤ 1.4 × 10⁻¹⁴ over 1,791 random cases → no false warning, no rounding needed |

**No engine, optimizer, formula or schema change.** One small Phase 4b edit extension (group `part`, approved in scope §17).

## 3. Functional specification

### 3.1 Operator picker (D6, D10)

**Opens from:** the operator line on a WS card ("Assign operator…"), the card ⋯ menu, the WS details drawer, and a merged frame ("Set operator for group…").

**Scope row (D10)** at the top of the picker, before any choice:
- Standalone WS: "Applies to WS4".
- Merged member: radio **Whole merged group (WS6 + WS7) — default** / **This workstation only (WS6)**, with each affected WS and its current operator listed. Choosing "this WS only" states that the engine will report `MERGED_OPERATOR_MISMATCH` if members differ.

**Candidate list** — `doc.context.operators` (the layout's snapshot; attendance is read-only, D11):
- Search by id or name (filters the list; typed text kept).
- Filter "Present only" (default **on**; the number hidden is shown; F2).
- For each candidate a **trial evaluation** (scope D6): apply `setOperator` (or the group batch) to a copy → `evaluateDocument` → diff against the current evaluation:
  - **new engine findings** caused by this choice (errors and warnings, with the engine's text): skill below minimum, training missing, absent, already used elsewhere (`DUPLICATE_OPERATOR`), merged mismatch;
  - **predicted load** of the target WS (merged: the unit's F19 predicted load) from the engine;
  - **performance per operation** on the target (engine allocation: value, source = history (n samples) / machine skill / standard).
- **Order (D6):** candidates with no new errors first, then by the engine's predicted load (lower first; `null` last), then by id. No new matching formula.
- The current operator is marked; actions: **Assign** (per row), **Remove operator** (sets `""`).
- Applying = one `setOperator` or one `batch` → **one undo step**; announcement lists the new engine errors; the picker closes and focus returns to the opener.
- Cost: ≈ 31 ms for 60 operators (measured); computed on opening and recomputed only if the document changes while open (F3).

**Edge cases:** an operator already on another unit is allowed (D3) and flagged before assigning; a WS without operations shows "no operations: load not computed" for every candidate (still assignable); an operator id not in the snapshot (imported data) is shown as "unknown to this layout's snapshot" and can be removed.

### 3.2 Merge / unmerge (D9)

- **Merge drawer** (F4), opened from the toolbar ("Merge…") or a card menu: checkbox list of **unmerged** workstations (number, machine, operator, Av, assigned ops). Selecting ≥ 2 shows the **preview**:
  - members, their **current Av and total** ("Available minutes are not changed; they total 120 — one operator provides 60"),
  - their operators ("Operators are not changed"; mismatch flagged),
  - the engine's new findings from a trial (e.g. `MERGED_AV_NOT_60`, `MERGED_OPERATOR_MISMATCH`), and offers the follow-up actions (Split Av, Set operator for group) **without applying them**.
  - **Merge** = one `mergeWorkstations` edit (one undo step). Refusals (already merged, < 2) come from the edit with its reason.
- **Unmerge** (F5): button on the merged frame → one `unmergeWorkstations` edit, no dialog (undoable); the effect note says Av is unchanged (v3 reset Av to 60 — not done here, D9).
- Engine findings on invalid merged configurations (`UNKNOWN_MERGE_WORKSTATION`, `DUPLICATE_MERGE_MEMBER`, `MERGE_TOO_SMALL`, `MERGED_AV_NOT_60`, `MERGED_OPERATOR_MISMATCH`) stay on the frame and in the constraint panel.

### 3.3 Group operations (with part)

- **Group drawer** (from the WS details drawer "Groups…" and, for assigned operations, from the bulk bar when every selected chip is on one WS): choose the section (assigned / support), tick ≥ 2 ungrouped operations, enter an optional **name** (kept exactly as typed), choose an optional **part** from the parts of the ticked operations in the OB (or "none"; F6) → one `groupOperations` edit (with `part`).
- **Ungroup:** from the group's label on a chip (menu) or the Groups list in the WS drawer → one `ungroupOperations` edit.
- Existing refusals (op not in section, already grouped, < 2) are shown with the edit's reason. Operations leaving a section already leave their group (4b effect, listed).
- Groups do not change calculations (organisational, v3 semantics); the board shows the group name and part on the chips.

### 3.4 Group operator (D9, D10)

- "Set operator for group…" on the merged frame opens the picker in **whole-group scope** (§3.1): affected WS and current operators listed before confirming; Assign = one `batch` of `setOperator` over the members. Never automatic on merge.

### 3.5 Split Av (D9)

- Button on a merged frame, enabled only for merged units. Opens a **preview**:
  - per member: assigned operations and their **Σ OB SMV** (v3 definition, scope §10), current Av, **proposed Av** from the engine's `splitMergedAvailableMinutes(memberSmv, 60)` — exact values stored, rounded only for display; "equal split" stated when no member has assigned SMV;
  - total before / after (after = 60 within the engine tolerance);
  - the engine's findings after the split (trial evaluation).
- **Apply** = one `batch` of `setAvailableMinutes` for the members whose value changes (one undo step). Never applied automatically (no change on merge, unmerge or operation moves).
- Validation: refused if the unit is no longer merged when applied (stale preview → recomputed).

### 3.6 Mobile background scroll (carried from 4d-3)

**Proposed fix in 4d-4 (F8):** while any drawer or dialog is open, the shared `Drawer` / `Dialog` set `overflow: hidden` on `document.body` and restore the previous value on close (nested-safe counter). Verified at 375 px: the page behind cannot scroll; the drawer body still scrolls. (Alternative: leave it to 4d-6.)

## 4. Undo / redo and change history

| Action | Undo steps | Persisted change log (D15) |
|---|---|---|
| Assign / remove operator (one WS) | 1 | — |
| Group operator / whole-group assign | 1 (batch) | — |
| Merge / unmerge | 1 | — |
| Group / ungroup | 1 | — |
| Split Av | 1 (batch) | — |

Undo / redo restore the complete document (layout, D9 reviews, change log, name) as in 4d-1/4d-2; the evaluation follows.

## 5. Accessibility

- Picker: search field labelled; result count announced (`aria-live`); candidates are a list of rows with an **Assign** button each; engine findings are text (not colour only); scope radios are a labelled group; Escape closes; focus returns to the opener.
- Merge / group drawers: checkbox lists with labels; previews update in an `aria-live` region; Apply buttons state what they do ("Merge WS6 + WS7").
- Merged frame actions (Unmerge, Set operator for group, Split Av) are buttons with full labels; Split Av preview is a table with headers.
- All drawers: existing focus trap and focus return (4d-3); **no hover-only or drag-only paths** — every 4d-4 action is buttons and checkboxes, so touch works without drag-and-drop.
- Announcements after each applied action include the engine's new errors (4d-2 pattern).

## 6. Files (proposed)

| File | Content |
|---|---|
| `utils/line-balancing/board/operatorCandidates.ts` | Trial evaluation per candidate (findings diff, predicted load, per-op performance), ranking, search / present filter, group-scope edits |
| `utils/line-balancing/board/mergeActions.ts` | Merge preview (members, Av total, operators, trial findings), member assigned SMV, Split Av proposal (engine function) and batch builder, group-part options |
| `utils/line-balancing/board/boardEdits.ts` | `previewEdit` also returns new / resolved **warnings** |
| `utils/line-balancing/layoutEdits.ts` | `groupOperations` optional `part` (scope §17) |
| `components/line-balancing/drawers/OperatorPicker.tsx`, `MergeDrawer.tsx`, `GroupDrawer.tsx`, `SplitAvDrawer.tsx` | §3 |
| Modified | `WorkstationCard` (operator button), `WorkstationGrid` (merged-frame actions), `WorkstationDrawer` (operator, groups), `OperationChip` (group menu), `BulkBar` (Group…), `WorkstationToolbar` (Merge…), `BoardInteraction` (drawer kinds), `Drawer` / `Dialog` (scroll lock, F8) |
| Tests | `utils/line-balancing/tests/phase4d/operatorsAndMerges.test.ts` |

## 7. Tests (node:test)

- **Operator candidates:** for fixtures, each candidate's findings equal the engine's diff (errors / warnings by code and text); predicted load equals the engine's trial `predictedLoad`; order = no-new-error first, then predicted load, `null` last, then id; absent → `OPERATOR_UNAVAILABLE`; already used → `DUPLICATE_OPERATOR`; trained / skill cases; "present only" filter and search never change the document.
- **Group scope:** whole-group assign = one batch over members (one undo step); "this WS only" → engine `MERGED_OPERATOR_MISMATCH`; affected-WS list equals the members.
- **Merge preview:** member list, current Av total, operators, trial findings equal `applyEdit` + `evaluateDocument`; merge / unmerge never change Av or operators (deep-equal on those fields); undo restores the document.
- **Split Av:** member SMV = Σ OB SMV of assigned ops; proposal = `splitMergedAvailableMinutes`; equal split when no SMV; applied Σ within `EPSILON` of 60 → no `MERGED_AV_NOT_60`; only changed members edited; one undo step; values stored exactly (no rounding).
- **Groups:** `part` stored as `PartInfo` from the OB; omitted key when "none" (no `undefined`); name kept as typed; ungroup; existing refusals.
- **Regression:** all 688 existing tests; selector / board-value equality after each new action; "no formulas in React" scan over new files.

## 8. Regression protection (browser, at the end of 4d-4 = Review 2)

1. 4d-3: WS details (Av / assigned / support / machine / device), support drawer, D9 Confirm / Replace, add / remove / renumber, settings — rerun the 4d-3 scenarios.
2. 4d-2: drag-and-drop, keyboard move, typed lists, bulk, save / conflict, leave guard.
3. 4b: storage self-test 7 / 7; backup panel.
4. 4c: wizard run → Open on board.
5. Approved version and phone: every new action absent / read-only; approved bytes unchanged.
6. 375 / 1024 / 1440 px, light / dark; scroll lock on phone (F8); no console errors.

## 9. Acceptance criteria (4d-4 portion of scope §23)

1. Operator picker reasons are exactly the engine's; ranking per D6; scope and affected WS visible before assigning (D10).
2. Merge / unmerge / group operator / Split Av are explicit, previewed (where multi-WS), one undo step, and never change Av, operators or assignments implicitly.
3. Groups with part work for both sections; calculations unaffected.
4. All actions keyboard- and touch-operable; announcements include new engine errors.
5. Tests, type-check, build (no warnings) pass; 4b / 4c / 4d-1…3 behaviour unchanged.
6. Then **Review 2** (4d-3 + 4d-4): report, and commit / push only after your approval.

## 10. Decisions for your approval

| # | Question | Options | Recommendation | Implications |
|---|---|---|---|---|
| **F1** | How a candidate is applied | **A.** "Assign" button per row; scope + affected WS shown above the list before any click; applies immediately (undoable). **B.** Select, then a separate confirmation dialog. | **A** | Meets D10 (shown before confirming) with one click; undo always available |
| **F2** | Absent operators in the picker | **A.** "Present only" filter on by default, count of hidden shown, toggle to include. **B.** Always listed (ranked last with the engine's reason). | **A** | Absent operators always get `OPERATOR_UNAVAILABLE`; hiding by default reduces noise, nothing is lost |
| **F3** | When trial evaluations run | **A.** All candidates on opening (≈ 31 ms), recompute on document change. **B.** Lazily per visible row. | **A** | Simple and fast enough; B only needed with far larger pools |
| **F4** | Merge entry | **A.** Merge drawer with a checkbox list and preview. **B.** A card selection mode on the board. | **A** | Keyboard / touch friendly; no new selection mode |
| **F5** | Unmerge confirmation | **A.** Immediate (undoable) with an effect note. **B.** Confirmation dialog. | **A** | Unmerge changes no values; undo is one step |
| **F6** | Group part options | **A.** Parts of the ticked operations (from the OB) or none. **B.** Any OB part. **C.** Free text. | **A** | Uses existing `PartInfo` ids/names; no invented parts |
| **F7** | Split Av total | 60 (one operator; the engine function's default, scope §10) | **60** | Matches F16 / `MERGED_AV_NOT_60`; not a new rule |
| **F8** | Mobile background scroll | **A.** Fix in 4d-4 (body scroll lock in the shared Drawer / Dialog). **B.** Assign to 4d-6. | **A** | Small, shared component; new drawers in 4d-4 would otherwise inherit the issue |

## 11. Out of scope for 4d-4

Saved-layout AI Suggest, `replaceLayout`, schema v2, technical details (4d-5); final parity / accessibility report (4d-6); attendance changes (D11); what-if, charts, approval UI, saved-layouts table (4e / 4f); any engine, optimizer or formula change; `nidle-react`.
