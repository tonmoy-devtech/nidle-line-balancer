# Phase 4c report: Layout wizard and AI Suggest

> **Status: implemented, awaiting review.** Phase 4d (the workstation board) has not been started.
> Reference: [phase-4c-scope.md](phase-4c-scope.md) (approved; D1–D19, plus the clarifications in §20.5).

## 1. Results

| Check | Result |
|---|---|
| `npm test` | **658 / 658 pass**: 609 existing + 49 new Phase 4c tests (127 suites) |
| `npm run typecheck` (`tsc -b`, strict) | Clean |
| `npm run build` | Succeeds, with **no chunk-size warning** and no circular-chunk warning. `chunkSizeWarningLimit` is not raised. |
| Browser, dev and built preview | All 5 styles produce 3 feasible alternatives. Main thread stays free: no long task over 50 ms; largest event-loop gap during a Jacket run was 41 ms, while the same job on the main thread blocks it for 617 ms. Cancel, stale results, D10, Open on board, manual start, leave guard, reload, unknown id, 4b self-test 7/7, Data & backup count. 1440 / 1024 / 375 px, light and dark. No console errors from the app. |

## 2. Implemented features (scope §2)

| # | Feature | Where |
|---|---|---|
| S1 | 4-step wizard at `/layouts/new` | `pages/line-balancing/LayoutWizard.tsx`, `components/line-balancing/wizard/WizardStepper.tsx` |
| S2 | Step 1: style, line, name (defaults to "style no · line" until the user types) | `wizard/StyleLineStep.tsx`, `services/line-balancing/masterData.service.ts` |
| S3 | Step 2: read-only OB with predecessors, Dep / inferred source, cycle marks; engine warnings and errors | `wizard/OperationsStep.tsx`, `operations/OperationsTable.tsx`, `operations/PrecedenceView.tsx` |
| S4 | Step 3: settings (kept as typed, validated with the engine's validators), F5 and present-operator references, read-only provisional rules, attendance and machine overrides | `wizard/ResourcesStep.tsx`, `utils/line-balancing/wizard/wizardState.ts`, `wizard/resourceOverrides.ts` |
| S5 | Step 4: input summary, AI Suggest, manual start | `wizard/StartStep.tsx`, `utils/line-balancing/wizard/manualStart.ts` |
| S6 | Web Worker with progress, cancel, error / crash / watchdog handling, stale protection | `workers/`, `services/line-balancing/optimizerClient.ts`, `hooks/useOptimizerWorker.ts` |
| S7–S10 | Alternative cards, comparison, explanations, optimality labels | `components/line-balancing/suggest/*`, `utils/line-balancing/suggestPresentation.ts`, `utils/line-balancing/kpiFormat.ts` |
| S11 | "Open on board": draft v1 through the 4b service | `utils/line-balancing/wizard/wizardDocument.ts` |
| S12 | Board-route handoff page | `pages/line-balancing/LayoutBoard.tsx` |
| S13 | Code splitting | `vite.config.ts`, `router.tsx`, `layouts/RootLayout.tsx` (Suspense), `components/common/PageLoading.tsx` |
| S14 | Loading, empty, progress, cancelled, failed, blocked, stale and saving states; leave guard | `suggest/OptimizerProgress.tsx`, `LayoutWizard.tsx` |
| S15 | `kpiFormat.ts` (display only) | `utils/line-balancing/kpiFormat.ts` |

## 3. Architecture and technical decisions

- **One source of truth for the editable layout.** The wizard never holds an editable layout. "Open on board" and manual start create the 4b draft v1, built from the **same** optimizer input that AI Suggest used. That input becomes the document's context snapshot, so what was optimized is exactly what is stored. A browser check compared the stored Jacket layout and KPIs with a main-thread run of the same input: identical.
- **User input is never changed.** Settings are stored as typed strings and checked with the engine's own validators. A planned MP of 2.5 stays "2.5", shows an error and blocks AI Suggest (D9). Machine counts are typed the same way.
- **No formulas in React.** The "better value" choice in the comparison is a tested pure helper (`betterObjectives`). The F5 reference calls the engine's `minimumManpower`. The existing "no formulas in React" scan covers all new components and passes.
- **Overrides (D8).** These are applied to a copy of the input, so master data is never touched (tested with a deep-frozen dataset). They are listed in the "created" change-log entry through an optional, backward-compatible `creationNote` in `layoutDocumentFactory.ts`. There is no schema change.
- **D10.** The Min Manpower card shows the target the engine used. A typed target is labelled "entered in step 3". An empty target shows the **derived** value, read from Max Output's engine evaluation, labelled "derived from Maximum Output's predicted output, not a target you entered". The tests also check that the engine's own note states the same value.
- **Stepper.** A small Tailwind stepper is used instead of PrimeReact `Steps`, because the app loads no PrimeReact theme and `Steps` would render unstyled. It's a visual-only change from the plan's component choice.
- **Suggest route.** `/layouts/:id/suggest` stays a placeholder. Its phase marker moved to 4d (D1/D2), and its description now says new layouts use the wizard's step 4.
- **No new dependency.** No Phase 1–3 engine file was changed. The new `optimizerJob.ts` sits in the optimizer folder but only composes existing public functions.

## 4. Web Worker

- **Contract** (`types/pre-production/optimizerWorker.types.ts`):
  - `run` (main → worker);
  - `progress` (stage, finished objective's label, completed / total, elapsed);
  - `result` (alternatives + comparison);
  - `error`.
  - Every payload is structured-clone safe.
- **`runOptimizerJob`** calls `optimizeMaxOutput`, then `optimizeMinManpower(input, maxOutput)`, then `optimizeBestSkillFit(input, maxOutput)`, then `compareAlternatives`. That is the same composition as `generateAlternatives`, plus progress.
- **Equivalence tests** run on all 5 styles × 2 settings (with a target, and with no target on another line).
  - They compare every field (objective, label, status, reason, plan, assignment, layout, evaluation, optimality, skill fit, utilisation, explanations, decisions, stats), plus workstation-and-operator assignments, feasibility, and the whole object.
  - The comparison rows are checked too.
  - Everything is repeated after `structuredClone`.
- **Client:**
  - one job at a time; increasing request ids;
  - only the latest request's messages are applied;
  - cancel = `terminate()`, and partial results are discarded (D5);
  - a new run supersedes the old one;
  - `error`, `onerror`, `onmessageerror` and a failed `new Worker()` all end in a "failed" state with a readable message, and the next run starts a fresh worker;
  - a 30 s watchdog (D6);
  - D9 blockers refuse a run without starting a worker.
- **Stale protection.** The input key is the canonical JSON of the optimizer input. A result is usable only while the key matches. Otherwise a banner appears and "Open on board" is disabled. Checked in the browser by changing NPT during a run.
- **Main thread.** The wizard chunk no longer imports any optimizer code. Progress labels come from the worker, so `OBJECTIVE_LABELS` isn't needed. On the built preview the worker loads as `optimizer.worker-*.js`, and `objectives-*.js` is not loaded on the wizard page. Only the Engine check self-test (4b) and the handoff page load it.

## 5. Optimization workflow

- **Cards:** status, optimality badge (D13: from `provenOptimal` only), manpower, workstations, predicted and standard-pace output, balance and line efficiency, skill fit, machine utilisation (Provisional), engine warning count, and the engine's method and note verbatim. An infeasible card shows the engine's reason.
- **Compare:** the `compareAlternatives` rows, with the better value highlighted using each row's own direction, Provisional rows badged, and no overall ranking (D12).
- **Explanations:** grouped by layout, diagnosis, workstation and operator, never rewritten, with the "Unquantified" tag. Across the 5 simulated styles, 10 of 902 explanations are unquantified (Best Skill Fit's method statement); the tag shows in the browser.

## 6. Bundle sizes (Vite production build)

| | Before (4b) | After (4c) |
|---|---|---|
| JS chunks | 1 chunk: **591.12 kB** (180.88 kB gzip), with a Vite warning | Largest chunk `vendor-react` **223.63 kB** (69.40 kB gzip). No warning. |
| Entry (`index`) | — | 22.10 kB (8.00 kB gzip) plus vendor-react, vendor-router (93.11 kB), vendor-primereact (63.85 kB), vendor-icons (15.63 kB) |
| Lazy pages | — | Wizard 48.02 kB, Rules & settings 12.74 kB, Engine check 14.14 kB, Board 3.22 kB, others < 1 kB; shared `layoutDocument.service` 63.23 kB and `vendor-zod` 54.20 kB load with the pages that use storage |
| Worker | — | `optimizer.worker` 61.41 kB, loaded only when AI Suggest runs |

- On the built preview, every route loads, including a deep link and an unknown path.
- No chunk request fails, and there is no circular-chunk warning.
- Stylesheets are kept out of the vendor groups. This avoids an empty vendor CSS file.

## 7. Tests added (49)

| File | Cases |
|---|---|
| `utils/line-balancing/tests/phase4c/optimizerJob.test.ts` | J1–J5: field-by-field equivalence (10 inputs), feasible / infeasible / heuristic coverage, progress order and labels, worker handler (result, thrown error, unknown request) |
| `services/line-balancing/tests/phase4c/optimizerClient.test.ts` | C1–C10: result, cancel, supersede, error / crash / unclonable data, watchdog (current and superseded), worker creation failure and retry, freshness, D9 blockers, reset / dispose |
| `utils/line-balancing/tests/phase4c/wizard.test.ts` | W1–W6 (gating, D9 kept-as-typed validation, engine validators, input equals `optimizerInputForStyle`, frozen-master overrides, machine counts, input key, default name, precedence gate on a synthetic cyclic OB); M1–M3; P1–P3; D10 (derived / entered / none, matching the engine's own target); D1–D5 document creation (storable, round trip, evaluation equals the worker's, overrides in snapshot and history, refusals, quota); comparison highlighting |

## 8. Changed and new files

- **New:**
  - `src/workers/optimizer.worker.ts`, `optimizerWorkerHandler.ts`;
  - `src/types/pre-production/optimizerWorker.types.ts`;
  - `src/utils/line-balancing/optimizer/optimizerJob.ts`;
  - `src/services/line-balancing/optimizerClient.ts`, `masterData.service.ts`;
  - `src/hooks/useOptimizerWorker.ts`;
  - `src/utils/line-balancing/wizard/{wizardState,resourceOverrides,manualStart,wizardDocument}.ts`;
  - `src/utils/line-balancing/{kpiFormat,suggestPresentation}.ts`;
  - `src/components/common/{PageLoading.tsx,uiClasses.ts}`;
  - `src/components/line-balancing/wizard/{WizardStepper,StyleLineStep,OperationsStep,ResourcesStep,StartStep}.tsx`;
  - `src/components/line-balancing/operations/{OperationsTable,PrecedenceView}.tsx`;
  - `src/components/line-balancing/suggest/{OptimizerProgress,AlternativeCard,ComparisonTable,ExplanationList,OptimalityNote}.tsx`;
  - 3 test files;
  - `docs/phase-4/phase-4c-scope.md`, `phase-4c-report.md`.
- **Modified:**
  - `vite.config.ts`, `src/router.tsx`, `src/layouts/RootLayout.tsx`;
  - `src/pages/line-balancing/{LayoutWizard,LayoutBoard}.tsx`;
  - `src/utils/app/navigation.ts` (suggest route marker and description);
  - `src/utils/line-balancing/layoutDocumentFactory.ts` (optional `creationNote`);
  - `README.md`.

## 9. Fixes found during verification

| Found | Fix |
|---|---|
| The wizard imported `OBJECTIVE_LABELS` from the optimizer, pulling 31 kB of optimizer code onto the main thread | The worker sends the finished objective's label in progress messages |
| Phone width: the attendance table's minimum width stretched its grid cell (step 3 at 576 px) | `min-w-0` on the grid children |
| Phone width: `sr-only` labels in the comparison table escaped the scroll container (517 px) | Table wrappers are `relative` |
| A test assumed 8 OVL machines on Line 03 (the real count is 10); the code reported the true value | Test reads the real inventory |
| Summary text used the internal label "D10" | Plain wording |

## 10. Known limitations and risks

- **Precedence errors** are covered by unit tests with a synthetic cyclic OB. None of the 5 simulated styles has a precedence error, so that state could not be shown with real data in the browser.
- **The leave guard on reload** uses the browser's own `beforeunload` prompt. Browsers suppress it when there was no user gesture; scripted reloads during verification produced Chrome's "blocked confirmation" console notice.
- **The handoff page** shows the "Saved as a draft" note from the navigation state, so it reappears if the page is reloaded right after saving (the statement stays true).
- **`/layouts/:id/suggest`** (AI Suggest for a saved layout) and the board are Phase 4d, as approved.
- **The watchdog (30 s)** is a constant, not a business rule. A slower machine with a much larger OB could hit it; it reports a clear error.
