# Phase 4c: Layout wizard and AI Suggest (scope for review)

> **Status: approved.** D1–D19 approved as recommended, with the clarifications in §20.5 (D9, D10, worker equivalence, bundle splitting). This document is the implementation reference.
>
> **Primary reference:** [phase-4-ui-architecture-plan.md](phase-4-ui-architecture-plan.md) §9, row **4c Wizard + AI Suggest**: *"4-step wizard, worker, alternative cards, comparison, explanations, 'Open on board'. Acceptance: all 5 styles produce 3 alternatives in the browser without freezing the UI; infeasible reasons shown."*
> Builds on [phase-4b-scope.md](phase-4b-scope.md) and [phase-4b-report.md](phase-4b-report.md). Where this scope refines or departs from the plan, it says so in §20.2.
>
> The workstation board is **Phase 4d** and is not part of this scope.

---

## 1. Purpose and objectives

Phase 4c gives an IE engineer the first half of the end-to-end journey in plan §3:

```
New layout wizard ── 1 Style & line ── 2 Operations & precedence ── 3 Resources ── 4 Start
                                                                                 ├─ AI Suggest ─► 3 alternatives ─► compare ─► explain ─► Open on board
                                                                                 └─ Manual start (blank / one operation per WS) ─────────────► Open on board
```

**Objectives:**
1. Collect every optimizer input explicitly and visibly: style, line, OB, settings, attendance and machines. Nothing is hidden, defaulted without being shown, or changed silently.
2. Run the **existing** local TypeScript optimizer (`src/utils/line-balancing/optimizer/`) in a **Web Worker**, with progress, cancellation, error handling and stale-result protection. The UI must never freeze.
3. Present the three alternatives honestly:
   - each objective's result or its infeasibility reason;
   - the engine's comparison table;
   - the rule-based explanations;
   - an "unquantified" mark where an explanation carries no computed number;
   - "Heuristic" or "Proven …" labels, and the optimality notes, exactly as the engine reports them.
4. Turn the chosen alternative (or a manual start) into a **Phase 4b draft v1** through the existing service, and hand off to the board route. The board itself is built in 4d.
5. Remove the production-build chunk-size warning through code splitting.

---

## 2. In scope

| # | Feature | Notes |
|---|---|---|
| S1 | 4-step wizard at `/layouts/new` (PrimeReact `Steps`, as in the plan) | Steps in §5 |
| S2 | Step 1: style and production-line selection, layout name | From the simulated dataset through a new `masterData.service` (plan §5) |
| S3 | Step 2: operations (OB) review and precedence check | OB of the chosen style, read-only (see D7). Precedence per operation, with explicit / inferred badges and Dep / cycle errors from `buildPrecedenceGraph`. |
| S4 | Step 3: resources | Settings (planned MP, target, Eff %, balance tolerance %, NPT %), attendance list and the line's machine inventory. Per-layout overrides are shown as such (D8). |
| S5 | Step 4: start | AI Suggest, or manual start (D14) |
| S6 | Optimizer Web Worker | Progress, cancellation, error and termination handling, watchdog, stale-result protection (§7) |
| S7 | Alternative cards | One per objective: status, headline KPIs, optimality label, infeasibility reason, "Open on board" |
| S8 | Alternative comparison | `compareAlternatives` rows: better value highlighted, provisional rows flagged |
| S9 | Explanations | Per alternative, grouped by scope (layout, diagnosis, workstation, operator), with the "Unquantified" mark |
| S10 | Honest optimality labels | Derived only from `OptimalityNote` (D13) |
| S11 | "Open on board" | Creates draft v1 with the 4b service and navigates to `/layouts/:versionId/board` |
| S12 | Board-route handoff page | Minimal read-only confirmation until 4d (D15) |
| S13 | Code splitting | Vendor chunks, lazy routes and the worker chunk. No Vite chunk-size warning. |
| S14 | Loading, empty, error, progress, cancelled and stale states; leave-wizard guard | §12 |
| S15 | `kpiFormat.ts` | The single place for KPI labels, units and display rounding (plan §5). Display only; no calculation. |

## 3. Out of scope (explicit)

| Item | Belongs to |
|---|---|
| Workstation board: KPI strip, OB table with ASN/Sup WS, WS cards, drag-and-drop, drawers, constraint panel, undo/redo wiring to real edits | **4d** |
| AI Suggest for an **existing saved** layout from the board (re-suggest into a new version) | **4d** (D1/D2) |
| What-if drawer, charts, skill heat-map, analytics page | **4e** |
| Review and approval screen, saved-layouts table, dashboard tiles, archive UI | **4f** |
| Editing the provisional rules per layout. The wizard shows them read-only with "Provisional" badges. | later (board settings, 4d+) |
| Editing OB operations (SMV, machine, Dep), or importing OB / layout files | not in the plan (D7) |
| Any change to Phase 1–3 formulas, rules, constraints or optimizer behaviour | requires separate approval |
| Real NIDLE data or APIs | Phase 5 |

---

## 4. User journey and screen workflow

| Step | Screen | User does | System does |
|---|---|---|---|
| 1 | Wizard step 1 | Chooses a style and a line; edits the layout name (prefilled with style no · line name) | Loads styles and lines (simulated badge visible) |
| 2 | Wizard step 2 | Reviews the OB and precedence | Shows the operations, predecessors, the source of each dependency, and Dep / cycle errors. Errors block AI Suggest with the engine's message. |
| 3 | Wizard step 3 | Enters settings; may mark operators absent or present and change machine counts for this layout | Validates with the engine's own validators. Shows overrides versus master data. Shows reference values (Minimum MP F5, present operators). |
| 4a | Wizard step 4, AI Suggest | Presses **Run AI Suggest**; may cancel | Worker runs the 3 objectives; progress per objective; then cards, comparison and explanations |
| 4b | Wizard step 4, results | Compares and reads explanations; presses **Open on board** on one feasible alternative | Creates draft v1 (origin = objective) and navigates to the board route |
| 4c | Wizard step 4, manual | Chooses **Blank** or **One operation per workstation** (D14) | Creates draft v1 (origin = manual) and navigates to the board route |
| 5 | `/layouts/:versionId/board` | Sees the handoff confirmation | Loads the version with the 4b service; the board arrives in 4d (D15) |

Going **Back** from step 4 to steps 1–3 is allowed at any time. Any input change marks existing results as **stale** (§7.5).

---

## 5. Wizard steps and their responsibilities

All wizard state is one plain object held by a pure reducer (`wizardState.ts`, §10). Steps only read and dispatch.

### Step 1: Style and line
- **Inputs:** style (required), line (required), name (required, non-blank, kept exactly as typed).
- **Shows:** style no, buyer, item, operation count and Style SMV (from the engine's `styleSmv`); line name and unit.
- **Next** is enabled when style and line are chosen.

### Step 2: Operations and precedence
- **Table:** seq, operation, part, machine type, SMV, TR (training required), Dep as typed, predecessors, source (explicit / inferred).
- **Precedence:** from `buildPrecedenceGraph(ob, collector, { assemblyPartNames })`, using the rules in force (the provisional defaults, labelled as such). Invalid Dep tokens and cycles are listed with the engine's warning text.
- **Gate:** error-severity precedence warnings disable **Run AI Suggest** in step 4 and show the reason. They don't block manual start; the board will show them.
- Read-only (D7).

### Step 3: Resources
- **Settings:**
  - planned MP;
  - target output per hour (may be empty, see D10);
  - target efficiency %;
  - balance tolerance %;
  - expected NPT %.
  - Prefilled from `DEFAULT_SETTINGS` (the approved v3 defaults: tolerance 10, Eff 85, NPT 0, target empty). Planned MP starts **empty** (D9).
- **Validation** reuses the engine's validators; no new ranges are invented:
  - Eff: `isPositivePercentUpToHundred`;
  - tolerance and NPT: `isPercentBelowHundred` (approved F6 / Q4 ranges);
  - planned MP: a positive whole number (D9);
  - target: empty, or > 0 (the optimizer's own condition);
  - every number finite.
  - Invalid values are shown inline and **block AI Suggest**. They are never corrected automatically.
- **Attendance:** operators with present / absent, prefilled from master data, plus trained operations and machine skills (read-only). Toggling creates a per-layout override (D8).
- **Machines:** the chosen line's inventory per machine type, prefilled from master data; edits are overrides (D8). The machine types the OB needs are listed next to it for reference.
- **Reference values** (display only, from engine functions):
  - Minimum MP (F5, `minimumManpower`) when a target is set;
  - the number of present operators.
- **Support mode** is not asked (D11).

### Step 4: Start
- **AI Suggest panel** (§6–§9).
- **Manual start** (D14):
  - **Blank**: `emptyLayoutFor(input)` (4b factory).
  - **One operation per workstation**: one WS per operation, in the engine's topological order; the machine type is the operation's own; Av is `DEFAULT_AVAILABLE_MINUTES`; operators are left empty (unstaffed). No operator is chosen automatically, because that would need a rule the plan doesn't define. Disabled when the precedence graph has a cycle.
- Both create draft v1 through the service (§10).

---

## 6. AI Suggest interaction and optimizer workflow

1. **Run AI Suggest** is enabled only when the inputs are valid (§5), there are no precedence errors, and no run is in progress.
2. The wizard builds `OptimizerInput` with `optimizerInputForStyle(dataset, styleId, lineId, settings)`, then applies the overrides with a pure `applyResourceOverrides(input, overrides)` (D8). The same input later produces the document's context snapshot (`contextFor(input)`), so what was optimized is exactly what is stored.
3. The input and its **input key** (canonical JSON, §7.5) go to the worker client.
4. The worker runs the three objectives in the engine's order: Max Output, then Min Manpower (reference: Max Output), then Best Skill Fit (reference: Max Output). It reports progress after each objective, then runs `compareAlternatives`.
5. The UI shows the cards, comparison and explanations when the result arrives, but only if it belongs to the latest request **and** the current input key (§7.5).
6. **Infeasible** alternatives show the engine's `reason` and have no "Open on board".
7. "Open on board" is available only on `status: "ok"` alternatives of a **non-stale** result. Every such alternative is feasible by the optimizer's contract. Before saving, `evaluateDocument(doc).feasible` is checked again; a mismatch is reported, never hidden.

---

## 7. Web Worker architecture and communication contract

### 7.1 Components

```
UI (wizard step 4) ─ useOptimizerWorker() ─ OptimizerClient ─ postMessage ─► optimizer.worker.ts ─ runOptimizerJob()
                                                    ◄─ progress / result / error ─┘                    (existing optimizer)
```

- **`runOptimizerJob(input, onProgress)`** (`src/utils/line-balancing/optimizer/optimizerJob.ts`) is pure and synchronous.
  - It calls the existing public functions `optimizeMaxOutput`, `optimizeMinManpower(input, maxOutput)`, `optimizeBestSkillFit(input, maxOutput)` and `compareAlternatives`.
  - It contains no optimization logic.
  - A test proves its result is `deepStrictEqual` to `generateAlternatives(input)` for all 5 styles, so it can never drift from the engine (D3).
- **`optimizer.worker.ts`** is a thin adapter: receives `run`, calls `runOptimizerJob`, posts messages, and catches every exception.
- **`OptimizerClient`** owns the worker's lifecycle. It is injectable (`createWorker`, `setTimeout`, `now`), so it is tested in Node with a fake worker.
- **`useOptimizerWorker`** is a thin React wrapper exposing `state`, `run(input, inputKey)` and `cancel()`.

### 7.2 Messages (`src/types/pre-production/optimizerWorker.types.ts`)

```ts
// main → worker
type WorkerRequest = { type: "run"; requestId: number; input: OptimizerInput };

// worker → main
type WorkerResponse =
  | { type: "progress"; requestId: number; stage: OptimizationObjective; completed: number; total: 3; elapsedMs: number }
  | { type: "result"; requestId: number; alternatives: LayoutAlternative[]; comparison: ComparisonRow[]; elapsedMs: number }
  | { type: "error"; requestId: number; message: string };
```

All payloads are structured-clone safe (plain data, Maps and Sets). A test checks `structuredClone(result)` is deep-equal to the result.

### 7.3 Client state machine

```
idle ──run──► running(requestId, stage, completed/3) ──result──► done(result, inputKey)
                 │  └─cancel──► cancelled (worker terminated)
                 │  └─error / onerror / onmessageerror / watchdog──► failed(message)
                 └─run again──► previous worker terminated; new request supersedes it
```

- **One job at a time.** A new run terminates the running worker and starts a fresh one. `requestId` increases on every run.
- **Cancellation** calls `worker.terminate()`. The engine is synchronous, so there's no cooperative abort. Partial results are discarded (D5). The next run creates a new worker.
- **Errors:**
  - an `error` message from the job;
  - the worker's `onerror` (script failure, uncaught exception) or `onmessageerror` (unclonable data);
  - `new Worker()` throwing.
  - Each gives `failed` with a readable message. The worker is terminated, and the next run starts fresh.
- **Unexpected termination or hang:** a watchdog (D6, default 30 s; measured runs take 75–545 ms) terminates the worker and reports a failure.
- **Late messages** whose `requestId` is not the current one are ignored, whatever their type.
- **No main-thread fallback.** Running the optimizer on the main thread would freeze the UI, which the plan forbids. If workers are unavailable, AI Suggest reports it, and manual start still works.

### 7.4 Bundling
- Vite native worker: `new Worker(new URL("../../workers/optimizer.worker.ts", import.meta.url), { type: "module" })`. No dependency is added.
- The optimizer code lands in the worker chunk. The main thread keeps only types and the engine functions it already uses.

### 7.5 Stale-result protection
- **Input key** = `canonicalJson(optimizerInput)` (4b `canonicalJson`). Every input change in steps 1–3 changes it.
- A result is **applied** only when `requestId === latest` and its `inputKey === currentInputKey`.
- If the inputs changed after a result arrived, the result stays visible but is marked **"Inputs changed: run AI Suggest again"**, and "Open on board" is disabled.
- A result therefore can never be saved for inputs other than those it was computed from.

---

## 8. Alternative generation, selection and comparison

- **Always three cards,** in engine order: Maximum Production Output, Minimum Manpower, Best Skill Fit / Lowest Risk (`OBJECTIVE_LABELS`).
- **Card content** comes only from engine fields, formatted with `kpiFormat.ts`:
  - status;
  - manpower and workstations;
  - predicted output, standard-pace output, balance and line efficiency;
  - optimality label (D13);
  - skill fit (minimum margin, average performance, history-backed share);
  - machine utilization with a **Provisional** badge;
  - constraint warning count.
  - **Infeasible:** the reason, with no KPIs.
- **Selection:** "Open on board" on one card (D16). There is no automatic "recommended" pick (D12).
- **Comparison tab:** the `compareAlternatives` rows exactly:
  - the better value per row is highlighted using the row's `better` field;
  - provisional rows carry the badge;
  - `null` shows as "—";
  - infeasible columns show the reason.
  - Values are rounded for display only.
- **Target note:** when the target is empty, the Minimum Manpower card says that its target is Max Output's predicted output. This is existing optimizer behaviour (D10).

## 9. Explanations and recommendation requirements

- **Source:** `LayoutAlternative.explanations` only. These are rule-based and computed by the engine from the final layout; there's no LLM.
- **Grouping:** layout summary, diagnosis, workstation (by WS no), operator.
  - Explanations with `quantified: false` get an **"Unquantified"** tag (plan principle 3).
  - Long lists are collapsible per group.
- **Optimality:** `OptimalityNote.method` and `note` are shown verbatim, and the label follows D13.
- **No invented recommendation.** The UI does not rank the alternatives or call one "recommended" (D12). It shows the trade-offs the engine computes. If you want a recommendation rule, it needs its own approval.

---

## 10. State management and integration with Phase 4b

- **Wizard state** (`src/utils/line-balancing/wizard/wizardState.ts`) is a pure reducer: `{ step, styleId, lineId, name, settings (as typed), overrides: { absent: string[], present: string[], machines: Record<string, number> }, manualKind }`. It is kept in memory (D17).
- **Derived values** are pure and memoized: `optimizerInput`, `inputKey`, `precedence`, `validation`, `contextSnapshot`. Nothing duplicates engine logic.
- **One source of truth for the editable layout.** The wizard never holds an editable `LayoutInput`. The only layout that becomes editable is the draft v1 that the 4b service stores. From then on it is the 4b document, used by the 4d board through `useLayoutDocument`.
- **Creating the draft:**
  - `documentFromAlternative(alt, params)` or `newDocument(manualLayout, { kind: "manual" }, params)`, where params come from the wizard: new random `layoutId` and `versionId`, name, style, line, `resolveRules(input.rules)`, `contextFor(input)`;
  - then `browserLayoutService().create(doc)`.
  - Every 4b guarantee applies: schema validation, atomic write, quota handling and the index.
- **Overrides recorded (D8):** the "created" change-log entry lists every attendance and machine override against master data. This needs a small, backward-compatible addition: an optional creation note in `layoutDocumentFactory.ts`. Schema v1 is unchanged (the entry is the existing `created` kind).
- **Errors from `create`** (`QUOTA_EXCEEDED`, `STORAGE_UNAVAILABLE`, `INVALID_DOCUMENT`) are shown with the service's message. The wizard and its results stay as they were, so the user can export a backup and retry.
- **D9 (Manual SMV)** cannot be pending on a new layout. `suggestBlockers` is wired into the client entry point anyway, so the re-suggest flow in 4d inherits the block.

## 11. Navigation and handoff to the 4d board

- "Open on board" and manual start navigate to `layoutPath(versionId, "board")`, so the URL id is the **versionId** (D18).
- Until 4d, the board route shows a read-only **handoff page** (D15):
  - the layout name, version, status, origin, style and line, and creation time, loaded with `service.get(versionId)`;
  - "Saved as a draft in this browser";
  - "The workstation board arrives in Phase 4d";
  - links to **New layout** and **Rules & settings → Data & backup**.
  - Unknown or unreadable ids show the 4b error message.
- **Leave guard:** leaving the wizard with entered inputs or results asks for confirmation (react-router `useBlocker`, already a dependency). After a successful "Open on board" the wizard is cleared, so no prompt appears.
- The `/layouts/:id/suggest` route stays a placeholder in 4c (D1/D2). Its `phase` marker in `navigation.ts` moves to `4d`.

## 12. Error, cancellation, loading and empty states

| State | Where | Behaviour |
|---|---|---|
| Master data loading | Steps 1–3 | Skeleton or spinner. Errors show the message and a retry. |
| No style / line chosen | Step 1 | Next disabled, with a hint |
| Precedence errors | Steps 2 and 4 | Listed; AI Suggest disabled with the reason |
| Invalid settings | Steps 3 and 4 | Inline messages; AI Suggest disabled; values never changed |
| No AI Suggest run yet | Step 4 | Empty state explaining the three objectives |
| Running | Step 4 | Progress "Objective n of 3: <label>", elapsed time, **Cancel**. Inputs stay editable; editing makes the run's result stale. |
| Cancelled | Step 4 | "Cancelled. No results kept." with **Run again** |
| Failed (error / crash / watchdog / no Worker) | Step 4 | Message, plus **Try again**; manual start still available |
| Result, some objectives infeasible | Step 4 | Their reasons are shown; the others are usable |
| Result, all infeasible | Step 4 | The reasons, plus a pointer to steps 2–3 and manual start |
| Stale result | Step 4 | Banner; "Open on board" disabled |
| Saving the draft | Step 4 | Buttons disabled; service errors shown and nothing lost |
| Board route, unknown or unreadable id | Handoff page | The 4b error message, plus links |

## 13. Responsive behaviour (plan decision 6)

- **Desktop ≥ 1280 px:** wizard content up to the full width; step 4 shows the cards in three columns, with the comparison and explanations below.
- **Tablet 768–1279 px:** cards in one or two columns; the comparison table scrolls horizontally inside its container.
- **Phone < 768 px:** the wizard and AI Suggest are **usable** (D19). Forms stack, cards stack, and tables scroll inside their container, with no horizontal page scroll. The read-only-on-phones rule applies to the board (4d), not to the wizard.
- Light and dark themes for every new element; the simulated badge stays visible (4a header).

## 14. Proposed files and components

| File | Content |
|---|---|
| `vite.config.ts` | `build.rollupOptions.output.manualChunks` vendor groups (react, router, primereact, zod) |
| `src/router.tsx` | `React.lazy` for heavy routes (wizard, Engine check, Rules & settings) with a suspense fallback |
| `src/workers/optimizer.worker.ts` | Thin worker adapter |
| `src/types/pre-production/optimizerWorker.types.ts` | Message contract |
| `src/utils/line-balancing/optimizer/optimizerJob.ts` | `runOptimizerJob` (composition only) |
| `src/services/line-balancing/optimizerClient.ts` | Worker lifecycle, request ids, watchdog, stale rules |
| `src/hooks/useOptimizerWorker.ts` | React wrapper |
| `src/services/line-balancing/masterData.service.ts` | Promise API over the simulated dataset (plan §5) |
| `src/utils/line-balancing/wizard/wizardState.ts` | Reducer, step gating, validation (engine validators) |
| `src/utils/line-balancing/wizard/resourceOverrides.ts` | `applyResourceOverrides`, `describeOverrides` |
| `src/utils/line-balancing/wizard/manualStart.ts` | Blank and one-operation-per-WS layouts |
| `src/utils/line-balancing/kpiFormat.ts` | Labels, units, display rounding, provisional flags (plan §5) |
| `src/utils/line-balancing/suggestPresentation.ts` | Optimality label mapping (D13), explanation grouping. No arithmetic. |
| `src/utils/line-balancing/layoutDocumentFactory.ts` | + optional creation note (backward-compatible) |
| `src/utils/app/navigation.ts` | `suggest` phase marker → 4d (D1/D2) |
| `src/pages/line-balancing/LayoutWizard.tsx` | The wizard page |
| `src/pages/line-balancing/LayoutBoard.tsx` | Handoff page (D15) |
| `src/components/line-balancing/wizard/` | `StyleLineStep`, `OperationsStep`, `ResourcesStep`, `StartStep` |
| `src/components/line-balancing/operations/` | `OperationsTable`, `PrecedenceView` (plan names) |
| `src/components/line-balancing/suggest/` | `OptimizerProgress`, `AlternativeCard`, `ComparisonTable`, `OptimalityNote` (plan names), `ExplanationList` |
| Tests | `src/utils/line-balancing/tests/phase4c/`, `src/services/line-balancing/tests/phase4c/` |
| Docs at the end | `docs/phase-4/phase-4c-report.md`, README status row |

No Phase 1–3 engine file changes.

## 15. Existing functions and services to reuse

| Need | Existing code |
|---|---|
| Optimizer input | `optimizerInputForStyle`, `resolveRules`, `DEFAULT_PROVISIONAL_RULES` |
| Objectives | `optimizeMaxOutput`, `optimizeMinManpower`, `optimizeBestSkillFit` (= `generateAlternatives`), `OBJECTIVE_LABELS` |
| Comparison | `compareAlternatives`, `ComparisonRow` |
| Explanations / optimality | `LayoutAlternative.explanations`, `.optimality` |
| Precedence | `buildPrecedenceGraph`, `WarningCollector` |
| Validation | `isPositivePercentUpToHundred`, `isPercentBelowHundred`, `isFiniteNumber` |
| Reference values | `styleSmv`, `minimumManpower` (F5) |
| Document | `documentFromAlternative`, `newDocument`, `emptyLayoutFor`, `contextFor`, `evaluateDocument`, `suggestBlockers` |
| Storage | `browserLayoutService` (`create`, `get`), `canonicalJson` |
| Defaults | `DEFAULT_SETTINGS`, `DEFAULT_AVAILABLE_MINUTES` |
| UI | `PageHeader`, `SimulatedBadge`, `ProvisionalBadge`, `EmptyState`, `PlannedScreen`, `ROUTES`, `layoutPath`; PrimeReact `Steps`, `Toast`, `Tag`; lucide icons |
| Data | `LINE_BALANCING_DATASET` (behind `masterData.service`) |

## 16. Testing strategy and test cases

`node:test` only; no new test library (plan decision 7).

| Group | Cases |
|---|---|
| **J: worker job** | J1 `runOptimizerJob` equals `generateAlternatives` (deepStrictEqual) for all 5 styles. J2 progress events: 3, in order, `completed` 1..3. J3 `structuredClone(result)` deep-equals the result. J4 the comparison equals `compareAlternatives(alternatives)`. J5 an exception inside a stage becomes an `error` response (worker adapter function, tested with a throwing stub). |
| **C: client** (fake worker, injected timers) | C1 run → progress → result → done. C2 cancel terminates the worker; later messages ignored; state cancelled. C3 a second run terminates the first; messages from the first are ignored. C4 `error` message → failed. C5 `onerror` → failed. C6 `onmessageerror` → failed. C7 watchdog → worker terminated, failed. C8 `new Worker` throws → failed; the next run retries. C9 result with an old `inputKey` → stale. C10 a run while D9 reviews are pending is refused (`suggestBlockers`). |
| **W: wizard state** | W1 step gating. W2 validation uses the engine validators (Eff 0 / 100.5, NPT 100, tolerance −1, MP 0 / 2.5 / NaN, target 0). Values are stored exactly as typed. W3 the input without overrides equals `optimizerInputForStyle`. W4 overrides change only the present flags and inventory; master data is untouched (deep-frozen). W5 the input key changes on every input change and is stable otherwise. W6 precedence errors (synthetic cyclic OB) gate AI Suggest. |
| **M: manual start** | M1 blank equals `emptyLayoutFor`. M2 one-op-per-WS follows the topological order, one ref per WS, machine = op type, Av default, operators empty. It passes the schema, and `evaluateLayout` runs. M3 disabled on a cyclic OB. |
| **D: document creation** | D1 the alternative's document passes `checkStorable`; save → reload is deep-equal; evaluation equals the worker result's evaluation. D2 the context snapshot reflects the overrides. D3 the "created" entry lists the overrides. D4 storage errors are reported and the wizard state is untouched. D5 the origin kind equals the objective; the manual origin is `manual`. |
| **P: presentation** | P1 optimality label mapping for every objective × `provenOptimal` × `lowerBound`. P2 explanation grouping keeps every explanation exactly once, in order. P3 `kpiFormat` display rounding never changes the stored value; null shows "—". |
| **Regression** | All 609 existing tests. The F2 "no formulas in React" scan covers the new components automatically. |
| **Build** | `npm run build` must print no chunk-size warning. Chunk sizes are recorded in the report. |

## 17. Browser verification requirements

Real browser (the desktop app's built-in browser), with screenshots in the report:
1. Wizard steps 1–3 for at least two styles: validation messages, overrides badge, precedence errors shown (using a style or Dep case that has them, if any exist in the data; otherwise covered by tests and noted).
2. **All 5 styles:** AI Suggest produces three cards (or infeasibility reasons), the comparison and explanations.
3. **No freeze:** during a run, a `PerformanceObserver` for long tasks on the main thread shows no task over 50 ms caused by the optimizer, and the UI stays responsive (typing in a field, the spinner animating).
4. Cancel during a run, then run again; change inputs after a result and confirm the stale banner and disabled "Open on board"; start a second run before the first ends and confirm only the second result shows.
5. "Open on board" creates draft v1. The handoff page shows it. The Data & backup panel counts it. A reload keeps it.
6. Manual start: both options create drafts.
7. Leave guard.
8. Light and dark themes; 1440, 1024 and 375 px widths; no horizontal page scroll; no console errors.
9. Phase 4b regression: the storage self-test still passes; export and import still work.
10. Built preview (`vite preview`): the worker loads from its own chunk; the network tab shows the lazy chunks loading.

## 18. Acceptance criteria

1. **Plan row:** all 5 styles produce 3 alternatives in the browser without freezing the UI; infeasible reasons are shown.
2. Worker: progress per objective, cancellation, error / crash / watchdog handling, superseded and stale results never applied or saved.
3. Results are bit-identical to `generateAlternatives`; no optimizer logic is duplicated; no Phase 1–3 file changes.
4. Comparison and explanations come from the engine only; the "Unquantified" and "Provisional" marks are shown; optimality labels come only from `OptimalityNote`; there is no invented recommendation.
5. "Open on board" and manual start create a valid draft v1 through the 4b service; the context snapshot and change log record the overrides; reload keeps the draft.
6. User inputs are never changed silently; invalid inputs block AI Suggest with a visible reason.
7. All existing and new tests pass; type-check clean; build succeeds with **no chunk-size warning**.
8. Desktop, tablet and phone behaviour as in §13; both themes; no console errors.
9. Phase 4b behaviour unchanged (self-test, backup, versioning).
10. Report with changed files, decisions, bundle sizes and results; then stop for review before 4d.

## 19. Implementation order (small reviewable steps)

Each step ends with its tests, `npm test`, `npm run typecheck`, `npm run build` and, where visible, a browser check.

| Step | Delivers | Visible check |
|---|---|---|
| 1 | Code splitting (vendor chunks, lazy routes); measure sizes. No behaviour change. | All routes still load; no build warning |
| 2 | Worker contract, `runOptimizerJob`, worker adapter, `OptimizerClient`, `useOptimizerWorker` (+ J, C tests) | Temporary check: none in the UI yet (verified in step 5) |
| 3 | `masterData.service`, `wizardState`, `resourceOverrides`, `manualStart`, `kpiFormat`, `suggestPresentation` (+ W, M, P tests) | — |
| 4 | Wizard UI steps 1–3 | Steps, validation, overrides, precedence |
| 5 | Step 4: AI Suggest panel with progress, cancel, error, stale, cards | All 5 styles, no freeze, cancel and supersede |
| 6 | Comparison tab, explanations, optimality notes | Content matches the engine |
| 7 | "Open on board", manual start, handoff page, leave guard, factory creation note (+ D tests) | Drafts created and reloaded; Data & backup counts |
| 8 | Responsive and theme pass, full browser verification, report, README | §17 complete |

Commit and push to `feature` only after all of §18 passes, and with your approval of the final report, as in 4b.

## 20. Risks, dependencies and decisions

### 20.1 Existing approved decisions this scope relies on (not reopened)
- **Phase 4 plan §10:**
  1. typed approver;
  2. dependencies;
  3. native drag-and-drop (4d);
  4. localStorage;
  5. approved versions immutable;
  6. desktop-first, tablet supported, board read-only on phones;
  7. logic tests plus browser checks.
- **Phase 4b D1–D10** (including the D9 Manual SMV confirmation and its AI Suggest block).
- **Engine rules Q1–Q4**, the combined minute rule, Min Manpower success on **predicted** output, and the six provisional assumptions (shown read-only).

### 20.2 Departures from the plan (reported, need your approval)

| Plan says | This scope | Why |
|---|---|---|
| Screen 5 "Automatic Balancing Results" at `/layouts/:id/suggest` (4a route table marks it 4c) | For a **new** layout, results live in wizard step 4 at `/layouts/new`. `/layouts/:id/suggest` (re-suggest for a saved layout) moves to 4d. | Nothing is saved before step 4 (plan screen 2), so a new layout has no id yet. Re-suggest for a saved layout must create a new version, and that conflicts with 4b's one-open-draft rule unless a new rule is decided; the board's AI Suggest button (4d) is where that is needed. See D1/D2. |
| Board route `/layouts/:id/board` (4d) | In 4c it shows a minimal read-only handoff page | Without it, "Open on board" lands on a placeholder with no confirmation that the draft was saved (D15) |
| Optimizer is "imported directly; optimizer in a worker" | The worker calls the three public objective functions through `runOptimizerJob`, tested equal to `generateAlternatives` | Gives progress per objective without changing Phase 3 code (D3) |

### 20.3 Decisions for you

| # | Question | Options | Recommendation | Implications |
|---|---|---|---|---|
| **D1** | Where do AI Suggest results appear for a **new** layout? | **A.** Wizard step 4 (`/layouts/new`); nothing saved until "Open on board". **B.** Save a setup draft at step 4 and run AI Suggest at `/layouts/:id/suggest`. | **A** | A keeps "nothing saved until step 4" and 4b's one-draft rule, and the origin is set correctly (`documentFromAlternative`). B honours the route, but creates empty drafts and then needs either a new change-log kind (schema v2 + migration) to record "layout replaced by AI Suggest", or a second draft (forbidden by 4b). |
| **D2** | AI Suggest for an **existing saved** layout (`/layouts/:id/suggest`) | **A.** 4d, with the board's AI Suggest button. **B.** 4c now. | **A** | B needs a new-version rule now (what happens when a draft is already open), and a direct-URL-only entry point until the board exists |
| **D3** | Progress granularity and orchestration | **A.** Per objective (3 steps): the worker composes the three public functions; a test proves equality with `generateAlternatives`; no engine change. **B.** Fine-grained progress (cycle-search iterations) via an `onProgress` callback added to the Phase 3 optimizer. | **A** | B changes Phase 3 code (needs approval) for finer progress on runs that take 75–545 ms. A's three steps are honest and sufficient. |
| **D4** | Bundle warning fix | **A.** Vendor `manualChunks` + lazy routes + worker chunk. **B.** Only raise `chunkSizeWarningLimit`. | **A** | Measured main bundle composition: react-dom 205 kB, react-router 94 kB, primereact 73 kB, zod 59 kB, optimizer only 30 kB. Moving the optimizer to the worker alone does **not** remove the warning; vendor splitting does. B hides the warning without improving loading. |
| **D5** | Cancellation and partial results | Discard partial results / keep finished objectives | **Discard** | Min Manpower and Best Fit depend on Max Output. Showing a partial set invites saving a result from an aborted run. |
| **D6** | Hung-worker watchdog | 30 s / other / none | **30 s** (a constant, not a business rule) | Runs take 75–545 ms. Without a watchdog, a hang only shows as an endless spinner. |
| **D7** | OB "selection / import" | **A.** The selected style's OB, read-only. **B.** Also copy from another saved layout. **C.** File import (CSV / Excel). | **A** | The plan has no OB file import, and C needs a file format spec (and `xlsx`, a new dependency). Copying a saved layout already exists in 4b (`saveAsCopy`) and gets a UI in 4f. OB editing belongs with the board's Operations tab (plan screen 3). |
| **D8** | Attendance and machine counts in step 3 | **A.** Editable per layout as overrides: stored in the layout's context snapshot, master data never changed, listed in the "created" change-log entry and badged in the UI. **B.** Read-only master data. | **A** | Matches plan screen 4 ("attendance list; machine inventory") and what-if needs. Needs the small factory addition (optional creation note); no schema change. |
| **D9** | Planned MP input | **A.** Empty by default; a positive whole number is required for AI Suggest. **B.** Prefill (e.g. present operators, or F5). | **A** | The optimizer floors a fractional planned MP silently (`Math.floor`). Requiring a whole number avoids a silent change, and a prefilled default would be an invented value. Reference values are shown beside the field. |
| **D10** | Empty target output | **A.** Allowed, with the card stating that Min Manpower then targets Max Output's predicted output (existing optimizer behaviour). **B.** Require a target. | **A** | No rule change; the behaviour is made visible |
| **D11** | Support mode in the wizard | **A.** Not asked; the cards state that AI Suggest layouts use minutes mode (the optimizer always writes minutes mode); mode changes happen on the board (4d). **B.** Ask, and warn when "pieces" is chosen. | **A** | Asking would invite a choice the optimizer overrides, which is a silent change |
| **D12** | A "recommended" alternative | **A.** None: per-KPI "better" highlighting from `compareAlternatives` only. **B.** A rule such as "highest predicted output". | **A** | B is a new business rule and needs your definition |
| **D13** | Optimality and gap labels | **A.** Badge from `provenOptimal` ("Proven optimal output" / "Proven minimum" / "Heuristic"; Best Fit: "Exact assignment on a heuristic plan"), plus the engine's `method` and `note` text verbatim, which already state bounds and gaps. **B.** Add a structured `gap` field to the Phase 3 optimizer. | **A** | B changes Phase 3 code. A introduces no new arithmetic in the UI. |
| **D14** | Manual start in 4c | **A.** Blank and one operation per WS (operators left unstaffed). **B.** AI Suggest only. | **A** | Part of plan §3 step 4 and the 4a route description ("then AI Suggest or manual start"). Leaving operators empty avoids inventing an assignment rule. |
| **D15** | Board route in 4c | **A.** Minimal read-only handoff page (name, version, status, origin; no KPIs, no editing). **B.** Keep the placeholder. | **A** | A confirms the save without starting 4d work |
| **D16** | After "Open on board" | **A.** The wizard ends; the other alternatives are not saved (the user is told). **B.** Allow saving several alternatives as separate drafts. | **A** | B creates several layouts from one wizard run. It is not in the plan. |
| **D17** | Wizard state across reloads | **A.** Memory only + leave guard. **B.** `sessionStorage` persistence. | **A** | B adds a second stored format to validate. The wizard takes about a minute to redo. |
| **D18** | Id in layout URLs | **A.** `versionId`. **B.** `layoutId` (the latest version). | **A** | Unambiguous, and approved versions are immutable. `layoutId` resolution can come with the 4f table if needed. |
| **D19** | Wizard on phones | **A.** Fully usable. **B.** Read-only. | **A** | Plan decision 6 restricts only the board |

### 20.4 Risks and missing information
- **OB data quality:** the simulated styles may contain no Dep or cycle errors, so the error states may only be testable with synthetic data in unit tests. If so, the report will say so.
- **Worker in Node tests:** Node has no browser `Worker` with Vite's URL import. The client is tested with an injected fake worker, and the real worker is verified in the browser (dev and built preview).
- **Long-task measurement** depends on the browser's `PerformanceObserver` support (Chromium supports it). If it is unavailable, responsiveness is shown by interaction during a run.
- **Bundle numbers** above are from an esbuild estimate of the current entry. The real Vite chunk sizes will be measured in step 1 and reported.
- **Missing information:** the phrase "OB selection/import workflow" from the request has no counterpart in the approved plan. D7 resolves it, unless a specific import format exists that I haven't been given.

### 20.5 Approved clarifications and technical safeguards

1. **D9, planned MP.**
   - A positive whole number is required.
   - A fractional value (e.g. 2.5) is **rejected with a validation error**, never rounded.
   - The exact typed value is kept in the wizard state and shown as typed.
   - AI Suggest stays disabled until it is corrected.
   - The Phase 3 optimizer is not modified (its internal `Math.floor` is never reached with a fractional value, because such input is never sent).
2. **D10, empty target.**
   - An empty target output is allowed.
   - Minimum Manpower then uses Max Output's **predicted output** as its target (existing optimizer behaviour).
   - The Min Manpower card shows this **derived target** explicitly: the value, and the text "Derived from Maximum Output's predicted output, not a target you entered".
   - The derived value is taken from the Max Output alternative's engine evaluation (`evaluation.metrics.kpis.predictedOutput`). The UI computes nothing.
   - Tests:
     - with an empty target, the job's Min Manpower result equals `optimizeMinManpower(input, maxOutput)`, and the presentation helper reports the derived target equal to Max Output's predicted output, marked "derived";
     - with a typed target, the helper reports the user's value, marked "entered";
     - when Max Output is infeasible and the target is empty, there is no derived target, and the card shows the engine's reason.
3. **Worker equivalence.**
   - `runOptimizerJob` is compared with `generateAlternatives` for all five styles.
   - It is compared field by field (objective, status, reason, station plan, workstation layout including every operator assignment, the full engine evaluation and feasibility, optimality method / proven / lower bound / note, skill fit, machine utilization, explanations, build decisions, stats) and also as a whole with `deepStrictEqual`.
   - The job's comparison rows must equal `compareAlternatives(generateAlternatives(input))`.
   - The same checks run on the result after `structuredClone` (what the worker posts).
4. **Bundle splitting.**
   - Actual Vite production chunk sizes are measured before and after and reported.
   - Vendor chunk splitting (`manualChunks`) and route-level lazy loading are implemented. `chunkSizeWarningLimit` is **not** raised.
   - Checks:
     - the build reports no circular-chunk warning;
     - every route loads in the built preview (`vite preview`), with no failed chunk requests and no console errors;
     - the worker loads from its own chunk;
     - a direct deep link to a lazy route works.

