# Phase 4d-3 — Workstation management, support, Manual SMV confirmation, settings (implementation plan for review)

> **Status: approved (E1–E7 as recommended).** Implemented as specified; stops before 4d-4 (Review 2 follows 4d-3 + 4d-4; no commit until then).
> Parent scope: [phase-4d-scope.md](phase-4d-scope.md) §7 (workstation management), §9 (constraints), §13 (undo), §24 step 4d-3, decisions D7 (add N WS), D8, D9, D15.
> Baseline: `feature` at `e85ecda` (4d-1 + 4d-2, Review 1 approved). The next review gate (Review 2) follows 4d-3 **and** 4d-4.

---

## 1. Objective

Make every workstation-level value and the line settings editable on the board, and close the known Review 1 limitation (D9 Manual SMV confirmation has no controls yet). Every change is an **existing Phase 4b pure edit** (or an atomic `batch`), evaluated live by the engine, undoable as one step, and saved through `saveDraft`. Nothing is clamped, defaulted or recalculated in React.

## 2. Audit: what 4d-3 can reuse (verified at `e85ecda`)

| Need | Existing edit / action | Notes |
|---|---|---|
| Machine type, device | `setMachineType`, `setDevice` | Text stored as given |
| Available minutes | `setAvailableMinutes` | Refuses only NaN / ±Infinity / −0; engine: `INVALID_AVAILABLE_MINUTES` (error, Av ≤ 0), `AVAILABLE_MINUTES_EXCEED_HOUR` (warning) |
| Explicit assigned minutes | `setAssignedMinutes(number \| null)` | `null` = derive (Av − support); engine shows source `explicit` / `derived` |
| WS support minutes | `setWorkstationSupportMinutes` | Minutes mode budget (F7): `supMin > 0` wins over per-op minutes; engine `SUPPORT_MINUTES_UNUSED` when nothing is supported |
| Per-op support | `addSupport`, `removeSupport`, `setSupportMinutes`, `setSupportPieces` | Both minutes and pieces are kept; `settings.supportMode` decides which the engine reads |
| Manual SMV | `setManualSmv(ws, section, value)` | Q1 section total written to every ref; `0` = no override; engine ignores invalid / inconsistent / exceeding values with warnings |
| D9 confirmation | reducer `confirmManualSmv`; `setManualSmv` resolves a pending review as "replaced" | Both write the change log (existing kinds) |
| Add / remove / renumber WS | `addWorkstation`, `removeWorkstation`, `renumberWorkstations` | Remove lists cascades in `effects`; renumber is explicit and updates merges |
| Settings | `updateSettings(patch)` | Support-mode switch keeps both values (effect note) |
| Multi-step actions | `batch` (4d-2) | All or nothing, one undo step |

**No Phase 4b, engine, optimizer or schema change is needed for 4d-3.** Only new UI components and small pure UI helpers (§6).

## 3. Functional specification

### 3.1 Workstation details drawer (opened from the card header or a "Details" button; keyboard accessible)

| Field | User action | Edit dispatched | Validation before dispatch | Engine impact / feedback |
|---|---|---|---|---|
| Machine type | Select from master machine types (simulated master list) or type a code | `setMachineType` | None beyond text (unknown codes kept as typed) | Machine mismatch / inventory errors appear (D3: allowed) |
| Device id | Text | `setDevice` | None | None (IoT validation is Phase 5) |
| Available minutes | Number field | `setAvailableMinutes` | Must parse to a finite number (§4) | Minute rule, load, outputs; Av ≤ 0 → engine error; > 60 → warning |
| Assigned minutes | Number field + "Derive from Av − support" toggle | `setAssignedMinutes(n)` / `(null)` | Finite number, or null | Source shown (derived / explicit); minute rule |
| WS support minutes | Number field | `setWorkstationSupportMinutes` | Finite number | F7 budget; the drawer states which values the engine reads (§3.2) |
| Manual SMV (assigned section, support section) | Number field per non-empty section; "0 = no override" | `setManualSmv` | Finite number | Engine's applied value or the reason it is ignored (warning shown next to the field) |
| D9 pending review (if any) | "Confirm value" / "Replace…" | reducer `confirmManualSmv` / `setManualSmv` | — | Review cleared, change-log entry written (existing), AI Suggest / approval unblocked |

Read-only context in the drawer: the engine's `minuteCheck` (entered values, total, excess, reasons), load / predicted load, this WS's engine errors and notes.

### 3.2 Support drawer (per workstation)

- Lists the WS's supported operations with **both** typed values (minutes, pieces), marking which one the engine currently reads:
  - Minutes mode: WS support minutes > 0 → "WS total in use (per-operation minutes not used)"; otherwise per-operation minutes.
  - Pieces mode: per-operation pieces.
  The marking is a display of the approved F7 rule's inputs, not a calculation; the allocated minutes shown are the engine's.
- Actions: add a supported operation (choose from the OB; starts at 0 / 0, flagged "set a value"), remove, edit minutes / pieces, edit WS support minutes. Each is one undo step.
- `ASSIGN_AND_SUPPORT_SAME_WS`, `SUPPORT_EXCEEDS_AVAILABLE`, `SUPPORT_MINUTES_UNUSED`, `INVALID_SUPPORT_VALUE` shown inline from the engine.

### 3.3 Add, remove, renumber workstations

| Action | Behaviour | Edit |
|---|---|---|
| **Add N** (D7) | Count field (1–50, E6) + optional machine type → one `batch` of `addWorkstation`; next free numbers; existing numbers unchanged; Av default 60 stated in the effect | `batch` |
| **Remove** | A dry-run of `removeWorkstation` lists its effects (ops left unassigned, support removed, merge change, Manual SMV dropped) in a confirmation dialog; an **empty** WS is removed without a dialog (E3). Undoable. | `removeWorkstation` |
| **Renumber** | Renumber drawer: current order with Move up / Move down (and drag) → preview "WS5 → WS3 …" → Apply = one `renumberWorkstations(order)`; merges follow (effect). Also offered when the engine reports duplicate / invalid WS numbers. | `renumberWorkstations` |

### 3.4 Manual SMV confirmation (closes the Review 1 limitation)

- The existing banner lists each pending review with **Confirm** and **Replace…** buttons (and links to the WS card); the WS drawer shows the same controls for its sections (E7).
- **Confirm** keeps the typed value for the new membership and records "confirmed" in the change log; **Replace** opens the M-SMV field (a new value, or 0 = no override) and records "replaced". Both undoable; the AI Suggest / approval block lifts when no review remains.

### 3.5 Settings drawer (from the board header)

- Fields: planned MP, target output (empty allowed), target efficiency %, balance tolerance %, expected NPT %, support mode (minutes / pieces).
- One `updateSettings` per committed field (one undo step each); support-mode switch shows the existing effect note ("both values kept").
- Validation per **E2** (decision below). KPI strip and cards recalculate immediately.

## 4. Input behaviour (all numeric fields)

- The field keeps the **typed text**. It dispatches only on Enter or blur (E1), and only when the text parses to a storable number; otherwise an inline error shows and **nothing is dispatched** (document unchanged).
- Escape reverts the text. A pending typed value is never overwritten by a document change (the 4d-2 list-cell rule).
- Values are stored exactly as parsed: no rounding, clamping or defaulting. Out-of-range values (e.g. Av 75, support 80 on Av 60) are stored and reported by the engine (D3, minute rule inline).
- Approved versions and phones: drawers open read-only (values shown, no inputs).

## 5. Undo / redo and change history

| Action | Undo steps | Persisted change log |
|---|---|---|
| Any single field commit | 1 | — (D15: notable events only) |
| Add N WS | 1 (batch) | — |
| Remove WS | 1 | "Manual SMV dropped" when a section with an M-SMV disappears (existing) |
| Renumber | 1 | — |
| Confirm / replace Manual SMV | 1 | "confirmed" / "replaced" (existing kinds) |
| Settings field | 1 | — |

## 6. Files (proposed)

| File | Content |
|---|---|
| `components/line-balancing/drawers/Drawer.tsx` | Accessible right-side drawer (focus trap, Escape, return focus); full-screen sheet on phones (read-only) |
| `components/line-balancing/drawers/WorkstationDrawer.tsx` | §3.1 |
| `components/line-balancing/drawers/SupportDrawer.tsx` | §3.2 |
| `components/line-balancing/drawers/SettingsDrawer.tsx` | §3.5 |
| `components/line-balancing/drawers/RenumberDrawer.tsx` | §3.3 |
| `components/line-balancing/board/AddWorkstationsControl.tsx`, `RemoveWorkstationDialog.tsx`, `ManualSmvReviewList.tsx` | §3.3, §3.4 |
| `components/line-balancing/board/NumberField.tsx` | §4 behaviour, shared |
| `utils/line-balancing/board/fieldParsing.ts` | Typed text → `{ ok, value }` (finite, not −0; empty → null where allowed); settings validation per E2 |
| `utils/line-balancing/board/workstationActions.ts` | Add-N batch builder, removal dry-run (effects via `applyEdit`), renumber order helpers (move up / down, preview mapping) |
| Modified | `WorkstationCard` (Details / Support / Remove buttons), `BoardHeader` (Settings, Add WS, Renumber), `EditorNotices` (review buttons), `LayoutBoard` |
| Tests | `utils/line-balancing/tests/phase4d/workstationManagement.test.ts` |

## 7. Tests (node:test)

- **Field parsing:** finite / NaN / ±Infinity / −0 / empty / whitespace / "1e3"; typed text never changed; E2 settings rules.
- **Add N:** count 1, 7, 50; refused 0 / 51 / 2.5 / text; one batch; next free numbers; nothing renumbered; one undo restores.
- **Remove dry-run:** effects listed equal the edit's effects (unassigned ops, support removed, merge dissolved, M-SMV dropped); empty WS → no confirmation needed; undo restores the complete document.
- **Renumber helpers:** move up / down at the ends, preview mapping, merges follow; applying equals `renumberWorkstations`.
- **Support view:** the "in use" marker for minutes mode with / without WS total and pieces mode equals the engine's `supportBudget` / entries for fixtures.
- **Manual SMV:** set → engine applied value; 0 → none; confirm and replace through the reducer clear the review and write the right log kinds; `suggestBlockers` empties.
- **Board values after each action** equal `evaluateDocument` (the 4d-1 selector equality test, extended to the new actions).
- Regression: all 676 existing tests; "no formulas in React" scan over the new folders.

## 8. Browser verification (at the end of 4d-3, before 4d-4)

1. Edit Av to 45 then 75 → minute rule / warnings inline, KPIs follow; undo / redo.
2. Explicit assigned minutes 50 → "set"; back to derived.
3. Support drawer: add support (minutes mode), switch to pieces mode, WS total vs per-op; `SUPPORT_EXCEEDS_AVAILABLE` example.
4. Manual SMV: set 0.2 on a two-op section; move an op out → review; Confirm from the banner; Replace from the drawer; change log entries after save.
5. Add 3 WS (one undo removes all 3); remove a non-empty WS (dialog lists effects; undo); renumber with merges.
6. Settings: invalid values per E2; support-mode switch note; KPIs recalculate.
7. Approved version and phone: drawers read-only.
8. Keyboard-only pass through every drawer; 1440 / 1024 / 375; light / dark; no console errors; 4b self-test and 4c wizard still pass.

## 9. Acceptance criteria (4d-3 portion of scope §23)

1. Every field in §3 editable on desktop / tablet, read-only on phones and approved versions.
2. Every change is one existing edit or one batch; one undo step; values stored exactly as typed; nothing clamped or auto-corrected.
3. The minute rule and every engine finding update inline after each change.
4. D9 confirmation / replacement works from the banner and the drawer; AI Suggest / approval blocks lift accordingly; change-log entries saved.
5. Add N (atomic), remove (dry-run effects, undoable), renumber (explicit, merges follow).
6. Tests, type-check and build (no warnings) pass; 4b / 4c behaviour unchanged.

## 10. Decisions for your approval

| # | Question | Options | Recommendation | Implications |
|---|---|---|---|---|
| **E1** | When a numeric field is applied | **A.** On Enter / blur (one undo step per committed value). **B.** On every keystroke. | **A** | B creates an undo step per character and evaluates half-typed values |
| **E2** | Settings validation on the board | **A.** Same rules as the 4c wizard: planned MP a positive whole number; Eff > 0 and ≤ 100; tolerance and NPT ≥ 0 and < 100; target empty or > 0. Invalid input shown inline and **not applied**. **B.** Store any finite value; rely on engine warnings (the engine then shows e.g. "NPT 120 … the default 0 % is used"). | **A** | A avoids storing values the engine would replace or ignore, and keeps settings valid for saved-layout AI Suggest (4d-5). B is closer to "engine judges everything" but stores values the engine substitutes. Neither modifies a typed value. |
| **E3** | Remove-WS confirmation | **A.** Dialog with the dry-run effects for a non-empty WS; empty WS removed directly (undoable). **B.** Always confirm. | **A** | Fewer dialogs; every removal is undoable |
| **E4** | Machine-type input | **A.** Master machine-type list plus free text (unknown codes kept as typed). **B.** List only. | **A** | Matches imported / v3 codes without inventing a mapping |
| **E5** | Drawer component | **A.** Own accessible Tailwind drawer (like the 4d-2 dialog). **B.** PrimeReact `Sidebar`. | **A** | The app loads no PrimeReact theme (same reason as the 4c stepper) |
| **E6** | Add-N range | 1–50 per action (refuse others with a message) / unlimited | **1–50** | UI guard against typos, not a business rule |
| **E7** | Where D9 confirm / replace lives | **A.** Banner (all pending) + WS drawer (its sections). **B.** Banner only. | **A** | Reachable from both places |

## 11. Out of scope for 4d-3

Operator picker, merge / unmerge, group operator, Split Av, groups with part (4d-4); saved-layout AI Suggest, schema v2, technical details (4d-5); final parity / accessibility report (4d-6); what-if, charts, approval UI, saved-layouts table (4e / 4f); any engine, optimizer or Phase 4b storage change; `nidle-react`.
