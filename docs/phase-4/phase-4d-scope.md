# Phase 4d: Workstation board (scope for review)

> **Status: approved (D1–D18 as recommended).** Implemented in review-gated steps (§24): 4d-1 + 4d-2 → Review 1; 4d-3 + 4d-4 → Review 2; 4d-5 + 4d-6 → final review. Clarifications at approval: D10 shows the affected workstations before confirming; D18 rename is an undoable reducer action saved through `saveDraft` (no new version); D17 commits only after each review is approved.
>
> **Primary reference:** [phase-4-ui-architecture-plan.md](phase-4-ui-architecture-plan.md) §9, row **4d Board**: *"KPI strip, OB table, WS cards, drag-and-drop, drawers (WS details, operator picker, support, group, merge), constraint panel, v3 feature parity. Acceptance: every v3 feature in §1.4 works. Live KPIs equal `evaluateLayout`. The minute rule shows inline."*
> Also: [phase-4b-scope.md](phase-4b-scope.md) / [report](phase-4b-report.md) (document, edits, undo, storage) and [phase-4c-scope.md](phase-4c-scope.md) / [report](phase-4c-report.md) (wizard, worker; D1/D2 moved saved-layout AI Suggest to 4d).

---

## 1. Objective and expected outcome

Turn `/layouts/:versionId/board` from the read-only handoff page into an **editable workstation board**:
- An IE engineer can inspect and change every part of a draft layout: operations, workstations, machines, operators, minutes, support, Manual SMV, groups and merges.
- The audited engine judges every change immediately.
- Changes are saved as Phase 4b versions, undone or redone exactly, and re-optimized with AI Suggest without losing unsaved work.

**Expected outcome:** the plan's 4d acceptance:
- every v3 board feature in plan §1.4 works, or is explicitly assigned elsewhere with your approval (§14);
- the live KPIs equal `evaluateLayout` / `evaluateDocument`;
- the combined minute rule shows inline on the affected workstation.

**Not in 4d:** what-if and charts (4e); review, approval and the saved-layouts table (4f); NIDLE integration (Phase 5); any optimizer or formula change.

---

## 2. Current implementation audit (verified in the repository at `8b0d269`)

| Area | What exists | Gap for 4d |
|---|---|---|
| Board route | `pages/line-balancing/LayoutBoard.tsx`: read-only handoff (name, version, origin, history) | The whole board |
| Document | `LayoutDocument` schema v1 (zod, strict): `layout`, `rules`, `context` snapshot, `manualSmvReviews`, `changeLog`, approval | No technical-details field; no change-log kind for "AI Suggest applied" (§17) |
| Edits | `layoutEdits.ts`: 22 pure edits: assign / unassign / move op; add / remove support; support minutes and pieces; WS support minutes; Av; explicit assigned minutes; Manual SMV; operator; machine type; device; add / remove WS; explicit renumber; merge / unmerge; group / ungroup; settings. Every edit lists its cascades in `effects` and never clamps. | No multi-edit step (merged-group operator, typed WS lists, bulk remove); no "replace layout" (apply AI Suggest); `groupOperations` cannot set a group part |
| Reducer / undo | `layoutDocumentReducer.ts`: 50-step undo / redo of the complete content (layout, D9 reviews, change log); D9 confirm; refuses edits on approved versions; `dirty` | Wiring to real UI; keyboard shortcuts |
| Hooks | `useLayoutDocument` (edit, confirm, undo, redo, load, markSaved), `useLiveEvaluation` (memoized `evaluateLayout` with the document's context) | Used by no screen yet |
| Service | `layoutDocument.service`: get, saveDraft (compare-and-set, `CONFLICT`, `unchanged`), createDraftFrom (edit an approved version / restore), saveAsCopy, approve (4f UI), archive, deleteDraft, health, backup | Nothing missing for 4d (§17) |
| Readiness | `suggestBlockers` (D9), `approvalBlockers`; `compareWithApproved` (D7 snapshot check) | UI |
| Engine outputs | `LayoutMetrics`: per-operation (WS lists, minutes, rate, workload, A.MAN, R.MAN, gap, predicted, control status, `allocationValid`); per-WS (support budget, assign capacity, assigned minutes and their source, `minuteCheck`, section M-SMV, allocation entries, load, predicted load, control status); per unit (standalone / merged, Σ Av, positions, active, `minuteValid`, F18 / F19 load); KPIs; `minuteViolations` (WS, excess, reasons); warnings with `wsNo` / `seq` / `operatorId` / `mcType` context. `ConstraintReport`: precedence, machine type, inventory, training, skill, max ops and parts (all **errors**), missing skill data (info). | Presentation only |
| Optimizer | `runOptimizerJob` in a Web Worker (`OptimizerClient`, `useOptimizerWorker`), progress / cancel / stale; suggest components (cards, comparison, explanations) | A saved-layout input builder; apply into the editor |
| Operator helpers | `resolvePerformance` / `buildPerformanceLookup` (source: history / machine skill / standard, sample count). Optimizer helpers (`rejectReason`, `skillMargin`, `predictedUnitCycle`) work on the optimizer's internal **station plan**, not on a saved `LayoutInput`. | The operator picker uses engine trial evaluations instead (§8, D6) |
| Measured cost | `evaluateDocument` on the largest layout (Jacket, 22 WS): **0.43 ms**. Trial-evaluating 60 operators for one WS: **31 ms**. | Live evaluation on every edit is fine; trial evaluations only on demand |

---

## 3. Functional requirements (summary)

| # | Requirement | Section |
|---|---|---|
| R1 | Board layout: header, KPI strip, WS area, OB table, constraint panel, drawers | §4 |
| R2 | Operation assignment: drag-and-drop, keyboard / menu, typed ASN / Sup WS lists, unassign, split, bulk | §6 |
| R3 | Workstation management: add / remove / renumber; machine, device, Av, explicit assigned minutes, support minutes | §7 |
| R4 | Operator assignment with engine-judged eligibility and performance source | §8 |
| R5 | Minute rule and constraint display, inline and in a panel, never auto-corrected | §9 |
| R6 | Operation groups and merged workstations, including explicit merged Av split | §10 |
| R7 | Live KPIs from the engine only | §11 |
| R8 | AI Suggest for a saved draft at `/layouts/:id/suggest`, sharing unsaved editor state | §12 |
| R9 | Undo / redo and change history for every edit | §13 |
| R10 | Save, conflict, approved read-only, leave guard | §5, §16 |
| R11 | v3 parity checklist | §14 |

---

## 4. Board UI structure

```
┌ Board header ─ name · v2 (draft) · Simulated · [Undo] [Redo] · Save (dirty●) · AI Suggest · Settings ─┐
├ KPI strip ─ MP · operators · std / planned / predicted output · bal. eff · line eff · bottleneck · CL/UCL/LCL · ⚠ n · Feasible ✔/✖ ┤
├ D9 review banner (when a Manual SMV awaits confirmation) ┤
├─────────── Workstation area (cards; merged groups framed together) ───────────┬── Constraint panel ──┤
├─────────── OB table (operations, ASN WS, Sup WS, R.MAN, A.MAN, workload) ─────┤  (errors, warnings,  │
└──────────────────────────────────────────────────────────────────────────────┴   minute violations)  ┘
Drawers (right): Workstation details · Operator picker · Support · Group · Merge · Settings · Renumber
```

### 4.1 Board header
- **Shows:** name, version and status, archived marker, origin, the simulated badge (global), "migrated from vN" when applicable, the dirty indicator and the last-saved time.
- **Actions:**
  - **Undo / Redo** (Ctrl+Z, Ctrl+Shift+Z / Ctrl+Y);
  - **Save** (Ctrl+S);
  - **AI Suggest** (→ `/layouts/:id/suggest`, keeping editor state);
  - **Settings** drawer.
- **Approved version:** a "read-only" banner. If `compareWithApproved` reports a difference, it also shows "Re-evaluation differs from the approved result" with the fields. The only action is **"Create a draft to edit"** (`createDraftFrom(id, "edit")`; `DRAFT_EXISTS` offers to open that draft).

### 4.2 KPI strip
- Values are read from `evaluation.metrics.kpis` and formatted by `kpiFormat.ts`: layout MP and planned MP, distinct operators, unstaffed positions, standard-pace / planned / predicted output, balance efficiency, line efficiency (planned and predicted), bottleneck workload with the bottleneck seqs, CL / UCL / LCL, takt, Minimum MP (F5), Σ A.MAN / Σ R.MAN, assigned / unassigned / invalid-allocation counts.
- **Status:** the number of minute violations, errors and warnings, plus **Feasible** (`evaluation.feasible`).
- **`null` KPIs** show "—" with the engine's reason. Examples: "unassigned operation", "minute-rule violation on WS4". This follows the approved rule that dependent KPIs are null.
- Clicking a count focuses the constraint panel.

### 4.3 Workstation card (one per WS, in `no` order)
| Part | Content | Actions |
|---|---|---|
| Header | WS no, machine type, merged badge, control status (over UCL / under LCL), D9 badge | Open details drawer; drag handle (target) |
| Operator | Name / id, performance source and sample count from `resolvePerformance`, "unstaffed", "absent" | Operator picker |
| Minutes | Av · assigned (with source: derived or explicit) · support budget · total; the minute check **inline**: valid, or each reason with the excess minutes in red | Edit in the details drawer |
| Load | F18 load and predicted load against UCL / LCL (engine values) | — |
| Assigned operations | Chip per op: seq, name, effective SMV, allocated minutes, split badge (also on WS n), group label | Drag; "Move to…" menu; unassign; select (bulk) |
| Support | Chip per supported op: minutes or pieces (by support mode) | Support drawer |
| Manual SMV | Section value per section; the "needs confirmation" state | Edit; confirm |
| Errors | This WS's constraint and metric warnings (`wsNo` match), with the engine's message | Focus in the panel |
| Empty WS | "Empty: not counted in layout MP" (engine: inactive unit) | Remove; drop target |

**Merged group:** member cards inside one frame. The frame shows the unit's operator, Σ Av, F19 group load, `minuteValid`, and `MERGED_AV_NOT_60` / `MERGED_OPERATOR_MISMATCH` warnings, with **Unmerge**, **Set operator for group** and **Split Av by assigned SMV** (D9 of this scope: explicit, previewed).

### 4.4 OB table
- **Columns:** seq, operation, part, M/C, SMV (OB, read-only), TR, ASN WS (editable list), Sup WS (editable list), rate, workload, predicted workload, R.MAN, A.MAN, gap, control status, "unassigned" and "invalid allocation" flags.
- **Row selection** for bulk actions.
- The OB data itself (SMV, Dep, TR, operations) is **read-only** (D2).

### 4.5 Constraint panel
- **Groups:**
  - minute violations (WS, unit, entered Av / assigned / support, total, **excess**, reasons);
  - constraint errors (precedence, machine type, inventory, training, skill, max ops, max parts);
  - metric errors;
  - warnings;
  - info.
- **Each item:** the engine message, plus a link that scrolls to and highlights the WS card or OB row it names.
- **Counts** match the KPI strip.

### 4.6 Responsive behaviour (plan decision 6)
- **≥ 1280 px:** grid of cards (4–6 per row), with the constraint panel on the right.
- **768–1279 px:** 2–3 cards per row; the constraint panel becomes a drawer; drag-and-drop works where the browser supports it; "Move to…" menus always.
- **< 768 px:** **read-only board** (header, KPI strip, WS list, OB table with horizontal scroll, constraint list). There are no edit controls, and a note says "Editing needs a tablet or desktop". Undo / Save are hidden. AI Suggest results are viewable; applying is disabled.

---

## 5. User workflows

| Flow | Steps |
|---|---|
| Open | Open `/layouts/:versionId/board` → the service loads the version → an unreadable or unsupported record shows the 4b message → a draft opens editable; an approved version opens read-only. |
| Edit | User action → one `LayoutEdit` (or one batch) → reducer → new document → `useLiveEvaluation` recalculates → KPI strip, cards, panel update. Effects (cascades) appear in a toast-style "What changed" list. |
| Save | Save → `saveDraft(doc, revision)`: `saved` (revision + 1, history kept), `unchanged`, `CONFLICT` (§16.3), quota / unavailable (message; nothing lost in memory). |
| Undo / redo | Restores the complete content; the evaluation follows automatically. |
| Re-optimize | AI Suggest → `/layouts/:id/suggest` (same editor state) → run → compare → **Apply to this draft** → back on the board with one undoable step (§12). |
| Approved | A read-only board → "Create a draft to edit" → navigates to the new draft's board. |
| Leave | Unsaved changes → confirm on route change (`useBlocker`) and `beforeunload`. |

---

## 6. Operation assignment

Every action below maps to existing edits (or to a `batch` of them, §17). Every result is evaluated by the engine. Nothing is clamped, and nothing is blocked except a structurally impossible request.

| User action | Behaviour | Data affected | Validation | Engine impact | Errors / edge cases | Tests |
|---|---|---|---|---|---|---|
| Drag an op chip onto another WS card (or press "Move to…" → WS) | `moveOperation(seq, from, to)` | Source and target `assignOps`; groups of the source (effect) | Unknown WS, op not on the source, already on the target → refused with the edit's reason (toast); nothing changes | Rates, workloads, loads, bottleneck, outputs; constraint check | Machine mismatch / precedence / max-ops → **allowed** and shown as engine errors (D3). Moving into or out of a section with an M-SMV → D9 review. | Reducer test per drop target; browser DnD and keyboard |
| Drag an op from the OB table (unassigned or assigned) onto a WS | `assignOperation(seq, ws)`; if the op is already elsewhere, it becomes a **split** (effect) | Target `assignOps` | Already in the target → refused | Split rate = Σ parallel rates (F11) | Ctrl/⌘-drag = add as split; plain drag of an assigned op from the table = move (D4) | — |
| Type an ASN WS list in the OB table (e.g. `3, 4`) | Diff against the current assignment → one `batch` of assign / unassign edits | Several WS | Each number must be an existing WS no. Unknown numbers → refused with the list of valid numbers. **No auto-create, no renumbering** (v3 did both silently). | As above | Empty list = unassign everywhere (the effect says "now unassigned") | Batch tests: diff, unknown numbers, atomicity |
| Type a Sup WS list | Diff → `addSupport` / `removeSupport` batch; new support starts at 0 min / 0 pcs, shown as needing values | `supportOps` | As ASN | Support budget, assigned capacity, minute rule | Assign and support on the same WS → engine `ASSIGN_AND_SUPPORT_SAME_WS` warning shown | — |
| Unassign (chip ✕, Delete key on a focused chip) | `unassignOperation` | `assignOps`, groups | — | Unassigned op → bottleneck and outputs null (engine) | The effect states the op is now unassigned | — |
| Bulk: select ops (checkboxes or Shift-click) → "Unassign selected" / "Move selected to…" | One `batch` | Several | All-or-nothing: any refused sub-edit refuses the batch | — | — | Batch atomicity |

- **Operation identity and SMV:** edits only move references (`OpRef.seq`). OB SMV is never edited; only the section M-SMV (Q1) can change effective SMV.
- **Drag-over hint (D5):** while dragging over a card, the card shows what the engine *would* report there (machine mismatch, precedence, max ops) from one trial evaluation (≈ 0.4 ms, throttled to one per target change). The drop is still allowed.

---

## 7. Workstation management

| Action | Edit | Rules and edge cases |
|---|---|---|
| Add workstation(s) | `addWorkstation` × n in one batch (count field, default 1); optional machine type | Next free numbers; others unchanged; Av = `DEFAULT_AVAILABLE_MINUTES` (a new WS default, stated in the effect) |
| Remove workstation | `removeWorkstation` | Confirm dialog listing the effects: ops left unassigned, support removed, merge group change, M-SMV dropped (D9 log). Undoable. |
| Renumber | `renumberWorkstations(order)` in a Renumber drawer (list with up / down and drag) | Explicit only; merged groups follow (effect) |
| Machine type | `setMachineType` (select from master machine types + free text for unknown codes) | Mismatch with ops → engine error, not blocked (D3) |
| Device | `setDevice` (text) | No IoT validation (v3 called a NIDLE API: Phase 5) |
| Available minutes | `setAvailableMinutes` (number input; stored as typed) | Non-finite / −0 refused by the edit; ≤ 0 or > 60 → engine warnings / violations |
| Explicit assigned minutes | `setAssignedMinutes` (number, or "derive" = null) | Shown with its source |
| WS support minutes | `setWorkstationSupportMinutes` | Minutes mode budget (F7) |
| Empty WS | — | Shown as inactive; a valid drop target; not counted in layout MP |
| Invalid configurations (duplicate / invalid WS numbers from imported data) | — | Engine errors (`DUPLICATE_WORKSTATION_NUMBER`, `INVALID_WORKSTATION_NUMBER`) in the panel; fixed with Renumber |

**Input handling:** number fields keep the typed text until it parses to a storable number. While it doesn't parse, an inline error shows and no edit is dispatched, so nothing is silently changed.

---

## 8. Operator assignment

- **Picker** (drawer, opened from the card): lists `doc.context.operators` (the layout's snapshot) with a search field.
- **Per candidate**, computed on demand by **trial evaluation** (D6): apply `setOperator(ws, candidate)` to a copy, run `evaluateDocument`, and read for this WS:
  - **Blocking engine errors** for that WS / operator: `SKILL_BELOW_THRESHOLD`, `TRAINING_REQUIRED_UNQUALIFIED`, plus metric warnings `OPERATOR_UNAVAILABLE` (absent), `DUPLICATE_OPERATOR` (already on another unit), `MERGED_OPERATOR_MISMATCH`.
  - **Predicted load** of the WS (engine `predictedLoad`) and the performance source per operation on it (`resolvePerformance`: history with samples / machine skill / standard).
- **Order:** candidates without new errors first, sorted by the engine's predicted WS load (lower first), then those with errors and their reasons. No new matching formula (D6). The cost is about 31 ms for 60 operators, computed once per opening.
- **Actions:**
  - assign (`setOperator`);
  - remove (`setOperator ""`);
  - reassign;
  - on a merged member, **"Assign to the whole merged group"** (batch over members, D10);
  - assigning someone already used elsewhere is allowed. The engine raises `DUPLICATE_OPERATOR`, and the picker says so before confirming.
- **Attendance** is read from the snapshot. Changing attendance on the board is **not** in 4d (D11): it is a what-if (4e) or a future "refresh from master data".

---

## 9. Constraint validation

- **Single judge:** the minute rule (`Assigned + Support ≤ Available`, with Av > 0, and assigned ≤ Av and support ≤ Av), the Phase 2 constraints and the metric checks all come from `evaluateDocument`. The UI never recomputes them.
- **Inline display (plan acceptance):**
  - each card shows `minuteCheck` (entered Av, assigned with its source, support, total, excess, reasons);
  - the minute violations list (`metrics.minuteViolations`) is in the constraint panel, with the WS, unit and excess minutes;
  - ops on a failing WS show "allocation invalid", and their dependent KPIs show "—" (approved invalid-WS behaviour).
- **Merged units:** `UnitMetrics.minuteValid` (every member valid, and Σ totals ≤ Σ Av) is shown on the merged frame.
- **Never auto-correct:** no edit or UI action changes a value to make a layout valid. "Split Av by assigned SMV" (§10) is a user-initiated, previewed action, never automatic.
- **Feasibility:** the "Feasible" badge = `evaluation.feasible`. An infeasible layout can be saved as a draft (4b) but not approved (4f, already enforced by the service).

---

## 10. Grouping and merging

**Operation groups** (`WSGroup`: gid, seqs, name, part; within one WS section):
- **Group:** select 2+ ops in one section → Group drawer (name, optional part) → `groupOperations`. This needs the small addition of an optional `part` argument (§17).
- **Ungroup:** `ungroupOperations`. An op leaving a section leaves its group (existing effect).
- **Display:** chips of a group are framed with the group name and part.
- **Engine:** groups don't change calculations; they are organisational (v3 semantics).

**Merged workstations** (`WSMergeConfig.wsIds` = WS numbers; one operator, Σ Av 60):
- **Merge:** select 2+ unmerged WS → Merge drawer → `mergeWorkstations`. The drawer shows the members' current Av and their total, and states "Available minutes are not changed" (4b I8).
- **Unmerge:** `unmergeWorkstations` (Av unchanged; v3 reset Av to 60, D9).
- **Split Av by assigned SMV** (explicit): the drawer shows the proposal from the engine's `splitMergedAvailableMinutes(memberAssignedSmv)`, where member assigned SMV = Σ OB SMV of each member's assigned ops (v3's definition), computed by a tested pure helper, not in React. **Apply** = one batch of `setAvailableMinutes`.
- **Operator:** "Set operator for group" = batch `setOperator` on every member.
- **Invalid merged configurations** (unknown member, duplicate membership, a group of one, Av ≠ 60, operator mismatch) are reported by the engine (`UNKNOWN_MERGE_WORKSTATION`, `DUPLICATE_MERGE_MEMBER`, `MERGE_TOO_SMALL`, `MERGED_AV_NOT_60`, `MERGED_OPERATOR_MISMATCH`) on the frame and in the panel.
- **Gaps vs v3, by design:** v3 copied the first operator to all members and auto-split Av on merge. Here both are explicit actions (D9).

---

## 11. Live KPI evaluation

- **Dependency:** every KPI depends only on `doc.layout` + `doc.rules` + `doc.context` (`useLiveEvaluation`). Any edit, undo or redo creates a new layout object, so the memo recalculates once per change.
- **Cost:** 0.43 ms per evaluation on the largest layout, well under the plan's 16 ms budget.
- **Displayed:** the KPI strip (§4.2), per-WS metrics (§4.3), per-op metrics (§4.4), per-unit metrics (§4.3 merged frame), warnings and constraints (§4.5).
- **Rules preserved:** invalid-WS behaviour (dependent KPIs null), predicted output with NPT only in F29, Min Manpower semantics untouched. React components only format.
- **Test:** for a set of edit sequences, the board's evaluation source equals `evaluateDocument(doc)` (deepStrictEqual). The "no formulas in React" scan covers every new component.

---

## 12. AI Suggest for saved layouts (`/layouts/:id/suggest`)

- **Shared editor state:** a parent route `/layouts/:id` holds `LayoutEditorProvider` (`useLayoutDocument` + save state). Its children are `board` and `suggest`, so moving between them keeps unsaved edits, undo history and the dirty flag (D12).
- **Input:** `optimizerInputFromDocument(doc)` (new pure helper) builds the optimizer input from the **document's own snapshot**: `layout.ob`, the current editor `settings`, `context.operators`, `context.machineInventory`, `context.helperMachineTypes`, `layout.performance`, `rules`.
  - A test proves that for a wizard-created document it equals the wizard's original input.
  - Master data is not re-read (4b D2).
- **Blocks:**
  - pending D9 Manual SMV reviews (`suggestBlockers`, approved D9);
  - invalid settings;
  - an approved version (read-only: create a draft first);
  - phones (view only).
- **Run:** the existing worker (`useOptimizerWorker`), cards, comparison and explanations components. The input key covers settings and snapshot, so editing settings while results show marks them **stale** (Apply disabled).
- **Apply to this draft (D13):**
  - a new `replaceLayout` edit swaps the alternative's `workstations`, `mergeConfigs` and `settings.supportMode` (always minutes, as the 4c D11 note says) into the draft;
  - effects list what was replaced (WS count before and after, support mode change);
  - one undo step restores the previous layout exactly;
  - the change history gets an "AI Suggest applied (objective, label)" entry. This needs a new change-log kind, hence schema v2 (§17, D14).
  - Unsaved board edits are **not discarded silently**: the apply dialog says "Replaces the current workstations (n unsaved edits are kept in undo history)".
- **Alternative: save as a new version** instead of replacing in place. Blocked by 4b's one-open-draft rule while the current draft exists. Listed in D13.
- **Approved versions:** never modified. Suggest from an approved version requires "Create a draft to edit" first.

---

## 13. Undo / redo and change history

| Edit | Undo step | Change log (persisted) |
|---|---|---|
| Move / assign / unassign / split / typed lists / bulk | 1 per action (batch = 1) | D9 review entries when sections with M-SMV change |
| Add / remove / renumber WS | 1 | M-SMV dropped (D9) when a WS with an M-SMV is removed |
| Operator assign / remove / group operator | 1 | — |
| Machine / device / Av / assigned min / support min | 1 | — |
| Manual SMV set / confirm / replace | 1 | Confirmed / replaced (existing) |
| Group / ungroup / merge / unmerge / split Av | 1 | — |
| Settings | 1 | — |
| Apply AI Suggest | 1 | "suggestApplied" (new kind, D14) |

- The change log records **notable events only** (the 4b design). The full edit trail is the undo history, in memory and limited to 50 steps.
- Logging every edit persistently would grow documents quickly; this is listed as D15 if you want it.
- **Save** keeps the undo history (4b). Undo after a save makes the document dirty again.
- **Keyboard:** Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y, not while typing in a field (the field's own undo applies there).

---

## 14. v3 feature-parity checklist

Source: plan §1.4 and the v3 code (`nidleweb-react`: `pages/pre-production/NewLineLayout.tsx`, `components/new-line-layout-v3/*`; inspected read-only).

| # | v3 capability | In the new project now | Phase | Differences / notes |
|---|---|---|---|---|
| 1 | Copy / import from breakdown (default one op per WS, or blank) | Yes (4c wizard manual start) | done | — |
| 2 | Copy / import from another layout | Service `saveAsCopy` (4b) | **4f** UI | v3 locked copy after the first save; here copies are new layouts |
| 3 | Top bar: Eff %, MP, Allow %; totals (SMV, assigned, support, operators) | Settings edit exists | **4d** | Settings drawer + KPI strip |
| 4 | Type ASN WS / Sup WS lists in the OB table | Edits exist | **4d** | No auto-create, no silent renumber (v3 did both) |
| 5 | Assign ops to a WS from the card | Edits exist | **4d** | Plus drag-and-drop and "Move to…" (new) |
| 6 | Support setup (minutes / pieces, Sup WS) | Edits exist | **4d** | Support drawer |
| 7 | Group / ungroup ops (name, part) | Edits exist (no part) | **4d** | `part` argument added (§17) |
| 8 | Merge WS (select ≥ 2) / unmerge | Edits exist | **4d** | v3 auto-copied the operator and auto-split Av, and reset Av to 60 on unmerge. Here these are explicit actions (D9). |
| 9 | One operator for a merged group | Engine checks mismatch | **4d** | "Set operator for group" batch |
| 10 | Operator search dropdown | — | **4d** | Engine-judged picker (D6) |
| 11 | IoT device id + validation against NIDLE | `setDevice` | **4d** (text) / **Phase 5** (validation) | No device API in the standalone app |
| 12 | M-SMV per section | Edit + D9 reviews | **4d** | D9 confirmation UI |
| 13 | Technical details per WS (method, pressure foot, feed dog, needle plate / size / point / thread, bobbin thread, direct-issue pcs, piece flow, rpm, notes) | **Not in the schema** | **4d (D1)** or later | Needs schema v2 (optional field) |
| 14 | Add N workstations | `addWorkstation` | **4d** | Count field → batch |
| 15 | Delete WS | `removeWorkstation` | **4d** | Effects listed; undoable |
| 16 | Renumber | v3 renumbered silently | **4d** | Explicit Renumber drawer only |
| 17 | Machine type per WS; M/C mismatch **blocked** | `setMachineType`; engine error | **4d** | Allowed with an engine error (D3) |
| 18 | Remove operations (select all / bulk) | Edits exist | **4d** | Bulk unassign. v3 "remove" also **deleted ops from the OB** through the API (see 19). |
| 19 | Edit OB: SMV, Dep, TR; add operations to the OB (Add Operation modal) | Read-only OB | **Not 4d (D2)** | Changes style data and the original SMV; needs its own rules |
| 20 | Control charts (op, WS, workload) | — | **4e** | Approved out of 4d |
| 21 | Save + confirm modal | Service `saveDraft` | **4d** | Versions instead of a lock; conflict handling |
| 22 | WS load / A.MAN / R.MAN display | Engine | **4d** | Correct formulas (audited), not v3's |

---

## 15. Component and module architecture

```
src/
  pages/line-balancing/
    LayoutEditorRoute.tsx        parent route /layouts/:id: loads the version, provides LayoutEditorContext
    LayoutBoard.tsx              board (replaces the handoff page)
    SuggestResults.tsx           saved-layout AI Suggest (replaces the placeholder)
  contexts/LayoutEditorContext.tsx   document + dispatch + evaluation + save state (plan §5)
  components/line-balancing/board/
    BoardHeader, KpiStrip, WorkstationGrid, WorkstationCard, MergedGroupFrame, OperationChip,
    OBTable, AssignListCell, ConstraintPanel, ReviewBanner, ReadOnlyNotice
  components/line-balancing/drawers/
    WorkstationDrawer, OperatorPicker, SupportDrawer, GroupDrawer, MergeDrawer, SettingsDrawer, RenumberDrawer, MoveToMenu
  hooks/
    useBoardDnd.ts               native HTML5 drag-and-drop + keyboard state machine
    useBoardShortcuts.ts         undo / redo / save shortcuts
  utils/line-balancing/board/
    boardSelectors.ts            per-WS / per-op / per-unit view models FROM the evaluation (lookup, no maths)
    assignListDiff.ts            typed ASN / Sup list → batch of edits
    operatorCandidates.ts        trial-evaluation ranking (D6)
    mergedAvProposal.ts          member assigned SMV + engine split (D9)
    optimizerInputFromDocument.ts
  utils/line-balancing/layoutEdits.ts   + batch, replaceLayout, group part (§17)
```

Reused: the 4c suggest components (`AlternativeCard`, `ComparisonTable`, `ExplanationList`, `OptimizerProgress`), `kpiFormat`, `uiClasses`, the 4b service, the reducer and the hooks.

## 16. Data flow and state management

### 16.1 One source of truth
`LayoutEditorContext` holds the `EditorState` (4b reducer). The evaluation is derived (`useLiveEvaluation`). Components receive view models from `boardSelectors` (memoized per WS by object identity) and dispatch `LayoutEdit`s. **No component holds a copy of layout data.**

### 16.2 Edit pipeline
```
UI event → LayoutEdit (or batch) → reducer.applyEdit → new doc (unchanged parts shared)
        → useLiveEvaluation (one evaluateLayout) → selectors → only changed cards re-render (React.memo + stable props)
```

### 16.3 Save and concurrency
- **Save:** `saveDraft(doc, savedRevision)`.
  - `saved` → `markSaved(newDoc)`.
  - `unchanged` → `markSaved(stored)`.
- **`CONFLICT`** (another tab saved first). A dialog offers:
  1. **Save mine as a new layout** (`copyOfVersion` of the editor content + `create`);
  2. **Load the saved version** (discards local edits after explicit confirmation);
  3. **Cancel**.
  - Nothing is overwritten.
  - A `storage` event listener warns early when another tab changes the open version.
- **Quota / unavailable:** the message is shown; edits stay in memory. Suggest exporting a backup.

### 16.4 Route state
- Leaving `/layouts/:id/*` with unsaved changes → `useBlocker` confirmation and `beforeunload`.
- Switching between `board` and `suggest` under the same id keeps the state.

## 17. Required Phase 4b changes

| Change | Why | Compatibility |
|---|---|---|
| `layoutEdits`: **`batch`** edit (sequential, all-or-nothing, effects concatenated) | One undo step for multi-WS actions (group operator, split Av, typed lists, bulk, add N WS) | New union member; existing edits unchanged |
| `layoutEdits`: **`replaceLayout`** (workstations, mergeConfigs, supportMode from an alternative; listed effects; `suggestApplied` effect) | Apply AI Suggest (§12) | New |
| `layoutEdits`: `groupOperations` optional **`part`** | v3 group part | Optional argument |
| Reducer: write a change-log entry for the `suggestApplied` effect | History of AI Suggest application | Needs the schema change below |
| Reducer: a `rename` action (undoable; the name is already part of `dirty`) | D18 | New action; no schema change |
| **Schema v2** (only if D14 and/or D1 are approved): change-log kind `suggestApplied`; optional `Workstation.techDetails` (D1) | See above | **First real migration:** v1→v2 changes only `schemaVersion` (v2 is a superset). Approved v1 records are never rewritten (migrated on read, 4b). A v1 app reading v2 records reports "unsupported" and keeps them. Tests C1–C7 repeated with the real registry. |
| Service | None. All needed operations exist. | — |

## 18. Required tests (`node:test`, no new library)

| Group | Cases |
|---|---|
| Edits (new) | `batch` (atomicity; one undo step; concatenated effects; D9 effects inside a batch); `replaceLayout` (exact replacement, effects, frozen input); group `part` |
| Selectors | View models equal the engine values (deep-equal fields); null KPIs carry the engine reason; per-WS error lists match warnings by `wsNo` |
| Assign lists | Typed list diff (add, remove, keep order, duplicates, unknown WS refused, empty = unassign, whitespace / invalid tokens kept as typed with an error) |
| Operator candidates | Order = no-new-error first, then engine predicted load; reasons equal the engine's codes; a duplicate operator is flagged; the merged group is handled |
| Merged Av proposal | Equals `splitMergedAvailableMinutes` of member assigned SMV (v3 definition); Σ = 60 exactly; applying = batch of `setAvailableMinutes`, undoable |
| Suggest input | `optimizerInputFromDocument` equals the wizard input for wizard-created documents (all 5 styles); stale key changes with settings; blocked by D9 reviews and by approved status |
| Live evaluation | After scripted edit sequences (including undo / redo), the board evaluation deep-equals `evaluateDocument` |
| Schema v2 (if approved) | Migration v1→v2 for every 4b fixture; approved bytes unchanged; v1 app sees v2 as unsupported; export / import across versions |
| Regression | All 658 existing tests; the "no formulas in React" scan over the new folders |

## 19. Browser verification scenarios

1. Open a wizard-created draft for each of the 5 styles; the KPI strip equals `evaluateDocument` (checked in the console against the same module).
2. Drag an op between WS; then the same with the keyboard ("Move to…", Enter / Space / Escape); then from the OB table; split with Ctrl-drag.
3. Typed ASN / Sup lists, including an unknown WS number (refused, nothing changed).
4. Create a minute violation (support 70 on Av 60): the inline excess on the card, the panel entry, KPIs "—" with the reason, Feasible ✖. Undo restores everything.
5. Merge two WS → `MERGED_AV_NOT_60` → "Split Av" preview → apply → warning gone → undo.
6. Operator picker: rejected candidates show the engine reasons; assign; duplicate warning; assign to a merged group.
7. M-SMV: move an op out of a section with an M-SMV → review banner → AI Suggest blocked → confirm → unblocked.
8. Save, reload, conflict from a second tab, quota message (self-test pattern).
9. Approved version: read-only, "Create a draft to edit", D7 difference banner (with a simulated changed snapshot).
10. AI Suggest from the board with unsaved edits → apply → undo returns the previous layout → save → the change log shows `suggestApplied`.
11. 1440 / 1024 / 375 px, light and dark; phone read-only; no horizontal page scroll; no console errors.
12. Phase 4b self-test and backup still pass; 4c wizard still works.

## 20. Accessibility

- **Drag-and-drop:**
  - every drag has a keyboard path: focus a chip → Space to pick up → arrow keys between cards (focus moves, the target is announced) → Space to drop / Escape to cancel;
  - the "Move to…" menu offers the same moves;
  - `aria-live` announces "Operation 7 moved to WS 4; 1 new error";
  - touch devices use "Move to…".
- **Validation:** cards, rows and inputs carry `aria-invalid`, plus `aria-describedby` pointing at the engine message. Colour is never the only signal (icons and text for over UCL / errors).
- **Drawers:** focus trap, Escape to close, focus returns to the opener. Dialogs for destructive actions.
- **Tables:** proper headers. The constraint panel is a list of links to the focusable targets.
- **Shortcuts:** documented in a "Keyboard" help popover. They don't act while typing.

## 21. Performance

- **Evaluation:** 0.43 ms per edit (measured). One evaluation per state change. No evaluation inside render loops.
- **Rendering:** the reducer shares unchanged WS objects, so `React.memo` cards with selector view models keyed by object identity re-render only changed workstations. The largest layout has 22 WS and 22 ops, so no virtualization is needed (re-check if a style exceeds about 80 WS).
- **Trial evaluations:**
  - drag-over hints: 1 per target change;
  - operator picker: about 31 ms per opening, memoized per (layout, WS).
- **Bundle:** board and drawers are lazy route chunks. The worker chunk is reused. Measured in the report; no Vite warning, threshold unchanged.

## 22. Risks, dependencies, unresolved questions

- **Schema v2** (if approved) is the first real migration. The 4b mechanics are tested, but this touches stored data. It will be covered by repeating the migration tests with the real registry, plus the browser self-test.
- **HTML5 drag-and-drop on touch tablets** is unreliable. "Move to…" is the guaranteed path; DnD on tablets is best-effort.
- **"Why this WS?" explanations** (plan screen 8) exist only for AI Suggest results, at generation time; they aren't stored and can't be regenerated for hand-edited layouts without the optimizer's session. The board shows engine diagnostics instead. A gap versus the plan (D16).
- **Change-log growth** if every edit were logged (D15).
- **IoT device validation** needs NIDLE: Phase 5.
- **Scope size:** this is the largest sub-phase. §24 splits it into reviewable steps.

## 23. Acceptance criteria

1. Every v3 capability in §14 marked "4d" works in the browser; the others are approved as assigned.
2. The live KPIs, per-WS, per-op and per-unit values equal `evaluateDocument` after every edit, undo and redo (tests + browser).
3. The minute rule shows inline on the affected card, with the excess minutes; nothing is auto-corrected.
4. Drag-and-drop and a full keyboard path for every assignment action; touch fallback.
5. Operator picker reasons equal the engine's; no new matching formula.
6. Merge, unmerge, group operator and split Av are explicit and undoable, with engine warnings shown.
7. Saved-layout AI Suggest runs in the worker from the document snapshot. It is blocked by D9 reviews and by approved status. Stale results can't be applied. Apply is one undo step, and the history records it.
8. Save / conflict / quota handled; approved versions read-only, with "Create a draft to edit" and the D7 difference banner.
9. Phones show a read-only board; desktop and tablet are editable; both themes; no horizontal page scroll; no console errors.
10. All tests pass (existing 658 + new); type-check clean; build without warnings; Phase 4b and 4c behaviour unchanged.
11. Report; then stop for review before 4e.

## 24. Implementation sub-phases (each ends with tests, build, browser check)

| Step | Delivers | Review point |
|---|---|---|
| 4d-1 | Editor route + context, read-only board: header, KPI strip, cards, merged frames, OB table, constraint panel, approved read-only + D7 banner, phone layout | — |
| 4d-2 | `batch` edit; move / assign / unassign via DnD, keyboard and "Move to…"; typed ASN / Sup lists; bulk; undo / redo / save / conflict / leave guard | **Review 1** (core editing) |
| 4d-3 | WS drawer (machine, device, Av, assigned, support minutes), add / remove / renumber, support drawer, M-SMV + D9 review UI, settings drawer | — |
| 4d-4 | Operator picker; merge / unmerge / group operator / split Av; groups with part | **Review 2** |
| 4d-5 | `replaceLayout`, `optimizerInputFromDocument`, saved-layout AI Suggest; schema v2 (if D14 / D1) with migration; tech details (if D1) | — |
| 4d-6 | Parity walkthrough, responsive and accessibility pass, report | **Final review** |

Commit and push only after the final acceptance passes, as before, unless you prefer commits at each review point (D17).

## 25. Decisions requiring your approval

**Existing approved decisions relied on (not reopened):**
- plan §10: typed approver, native DnD with a keyboard alternative, localStorage, approved immutable, desktop-first with the board read-only on phones, logic tests + browser;
- 4b D1–D10 (incl. D9 Manual SMV and its AI Suggest block, I8 "merge doesn't change Av");
- 4c D1–D19 (saved-layout AI Suggest in 4d; support mode minutes in AI Suggest layouts).

**New:**

| # | Question | Options | Recommendation | Implications |
|---|---|---|---|---|
| **D1** | v3 technical details per WS (12 fields) | **A.** In 4d via schema v2 (optional `techDetails`, free text / numbers, no calculation). **B.** Defer (later phase). | **A**, in step 4d-5 | Plan §1.4 lists "technical details" for parity. Needs schema v2 (shared with D14). |
| **D2** | OB editing on the board (SMV, Dep, TR, add / remove operations) | **A.** Read-only in 4d. **B.** Editable. | **A** | Editing changes style data and the original SMV the user asked to preserve; Q1 M-SMV is the approved way to adjust work content per section. B needs its own rules (versioning of the OB, precedence re-inference). |
| **D3** | Constraint-breaking moves (machine mismatch, precedence, max ops, inventory) | **A.** Allow, show engine errors immediately (layout not feasible). **B.** Block like v3 did for machine mismatch. | **A** | Matches "never clamp; problems appear as errors". Approval is already blocked while infeasible. |
| **D4** | Plain drag of an op that is already assigned, from the OB table | **A.** Move (from its only WS; if split, ask which). Ctrl-drag = add as split. **B.** Always add (split). | **A** | Splits are deliberate. |
| **D5** | Drag-over preview of engine errors at the target | Yes / no | **Yes** | One trial evaluation (≈ 0.4 ms) per target change |
| **D6** | Operator ranking | **A.** Engine trial evaluation: no-new-error first, then lower engine predicted WS load, with the engine's reasons. **B.** No ranking (alphabetical) with reasons. | **A** | No new formula; ordering by an engine value. About 31 ms per picker opening. |
| **D7** | Add several WS at once | Count field (batch) / one at a time | **Count field** | v3 parity |
| **D8** | Typed ASN / Sup WS numbers that don't exist | **A.** Refuse with the list of valid numbers. **B.** Auto-create like v3. | **A** | v3 auto-created and renumbered silently. A keeps creation explicit (Add WS). |
| **D9** | Merged Av and operator | **A.** Explicit "Split Av by assigned SMV" (preview, engine `splitMergedAvailableMinutes`) and "Set operator for group" actions; merge and unmerge never change Av or operators. **B.** Automatic like v3. | **A** | Consistent with 4b I8 and "never silently modify values" |
| **D10** | Assigning an operator to one member of a merged group | **A.** The picker offers "this WS only" and "whole group" (default: whole group). **B.** Whole group only. | **A** | Engine flags a mismatch either way |
| **D11** | Attendance / machine inventory changes on the board | **A.** Not in 4d (read-only snapshot; what-if in 4e). **B.** Editable on the board (needs the context in undo and the document content). | **A** | Keeps 4d bounded |
| **D12** | Board and suggest share unsaved state through a parent route `/layouts/:id` | Yes / save before suggest | **Yes** | Never discards unsaved edits; no forced save |
| **D13** | Applying a saved-layout AI Suggest result | **A.** Replace the draft's workstations in place (one undo step, logged). **B.** Create a new version (conflicts with one-open-draft unless the current draft is saved and closed). | **A** | B needs a new 4b rule |
| **D14** | Record "AI Suggest applied" in the persisted change history | **A.** Yes: new change-log kind (schema v2 + migration). **B.** Only in the undo history (not persisted). | **A** (together with D1) | Your 4d brief asks to preserve change history. A is the first real schema migration. |
| **D15** | Persist every edit in the change log | **A.** No (notable events only, as 4b). **B.** Yes. | **A** | B grows documents (≈ 200 bytes per edit) and changes 4b semantics |
| **D16** | "Why this WS?" on the board | **A.** Not in 4d: show engine diagnostics; explanations only in AI Suggest results. **B.** Re-run the optimizer's explanation module on edited layouts (needs a session from a plan, which doesn't exist for hand edits). | **A** | Plan screen 8 gap; reported, not invented |
| **D17** | Commits | **A.** One commit at the end, after final acceptance (as 4b / 4c). **B.** Commit at each review point (§24) after your approval. | **B** | Smaller, reviewable increments on `feature`; never pushed to `development` |
| **D18** | Rename a layout on the board | **A.** Yes (header field; saved with `saveDraft`, which allows name changes). **B.** Leave to 4f. | **A** | Small; already supported by the service |
