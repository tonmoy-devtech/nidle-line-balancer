# nidle-line-balancer

AI-Assisted Automatic Sewing Line Balancing System. **"AI-Assisted" is a product name.** The system uses algorithmic optimization and rule-based explanations. It does **not** use an LLM, machine learning, or any paid or external AI service.

**Status: Phases 1–4 done.** It is a mockup: it runs in the browser on simulated data and stores layouts in localStorage. Phase 5 (real NIDLE data) has not started. See the status table below.
The audited engine is the single source of truth for both the manual line-layout board and the **AI Suggest** button.

## Commands

| Command | Does |
|---|---|
| `npm install` | Installs dependencies (npm, `package-lock.json`). |
| `npm run dev` | Vite dev server at http://localhost:5174 (5174 so it can run beside nidleweb-react on 5173). |
| `npm run build` | Strict type-check (`tsc -b`), then a production build into `dist/`. |
| `npm run preview` | Serves the production build. |
| `npm test` | Runs all unit tests with Node's built-in `node:test` (Node ≥ 23.6 runs `.ts` natively). |
| `npm run typecheck` | Runs `tsc -b` (app + Vite config projects) in strict mode. |
| `npm run test:coverage` | Runs the tests with Node's built-in code coverage (engine files only). |
| `npm run bench:suggest` | AI Suggest benchmark on the simulated data (5 styles × 3 lines × Planned MP 12–30). Options: `LB_GAP` (`off`, `1`, `2`), `LB_SUPPORT=off`, `LB_OUT`, `LB_COMPARE` (a saved result). Results: [docs/ai-suggest-improvement](docs/ai-suggest-improvement/report.md). |

**Stack** (same as nidleweb-react): React 19, TypeScript ~5.8, Vite 6 with `@vitejs/plugin-react-swc`, Tailwind CSS v4 (`@tailwindcss/postcss`, `data-theme` dark mode), PrimeReact 10, lucide-react, react-router 7, zod.

The Phase 1 technical audit is in [docs/audit/phase-1-calculation-audit.md](docs/audit/phase-1-calculation-audit.md). Its tests (`tests/audit/`) check every formula against an independent exact-arithmetic oracle (`exactOracle.ts`) and against hand derivations.

## Status

| Phase | Content | Status |
|---|---|---|
| 1 | Calculation engine F1–F29, business rules Q1–Q4, combined minute rule, audit | Done ([audit](docs/audit/phase-1-calculation-audit.md)) |
| 2 | Simulated data for 5 styles, precedence, layout constraints, `evaluateLayout` feasibility gate | Done ([report](docs/phase-2/phase-2-data-precedence-constraints.md)) |
| 3 | Automatic balancing: 3 objectives, exact operator assignment, local search, explanations, comparison (`src/utils/line-balancing/optimizer/`). The optimizer what-if module was removed in the simplification: attendance and machine scenarios are set in wizard step 3. | Done ([architecture & results](docs/phase-3/phase-3-architecture.md)) |
| 4a | App shell: router, sidebar / header, light-dark theme, "Simulated data" badge, placeholder screens, read-only Rules & settings ([plan](docs/phase-4/phase-4-ui-architecture-plan.md)) | Done |
| 4b | Layout document schema v1 (zod), versioned localStorage repository, migrations, backup export/import with SHA-256, pure layout edits + undo/redo, D9 Manual SMV confirmation, live evaluation, Data & backup panel, browser storage self-test ([scope](docs/phase-4/phase-4b-scope.md), [report](docs/phase-4/phase-4b-report.md)) | Done |
| 4c | 4-step new-layout wizard, AI Suggest in a Web Worker (progress, cancel, stale protection), alternative cards, comparison, explanations, Open on board / manual start into draft v1, code splitting ([scope](docs/phase-4/phase-4c-scope.md), [report](docs/phase-4/phase-4c-report.md)) | Done |
| 4d | Layout board: drag and drop, workstation management, operators, merges and groups, undo/redo, AI Suggest on a saved layout, schema v2, technical details ([scope](docs/phase-4/phase-4d-scope.md), [report](docs/phase-4/phase-4d-final-report.md)) | Done |
| 4e | KPI & workload analytics: control chart, operator loads, settings what-if ([report](docs/phase-4/phase-4e-report.md)). The skill heat-map is no longer shown; its unused code was removed in the simplification. | Done |
| 4f | Review & approval, saved layouts table with version history, dashboard, read-only master data ([report](docs/phase-4/phase-4f-report.md)) | Done |
| 5 | Real NIDLE data and IoT | Not started |

## Folder structure (same conventions as nidleweb-react)

```
src/
  pages/, components/, layouts/, hooks/, contexts/   React UI (no formulas)
  router.tsx                                    every route (paths in utils/app/navigation.ts)
  services/line-balancing/                      master data, layout documents, localStorage repository, backup, optimizer client
  schemas/line-balancing/                       zod schema of the stored layout document
  static-data/line-balancing/                   simulated styles, operators, machines and lines
  workers/                                      AI Suggest Web Worker
  utils/line-balancing/optimizer/               Phase 3 optimizer
  utils/line-balancing/{board,wizard}/          pure helpers behind the board and the wizard
  types/pre-production/lineBalancing.types.ts   input / result / warning types
  utils/line-balancing/                         the calculation engine
    lineBalancingConstants.ts    every business number (60 min/hr, 30 samples, default NPT, FREE_TYPES)
    lineBalancingValidation.ts   safe number parsing, range checks, WarningCollector
    lineBalancingCalculations.ts pure scalar formulas F1–F6, F12–F15, F21–F26, F29
    workstationAllocation.ts     per-WS minute allocation, section M-SMV, support budget (F2, F7–F11)
    workstationMerge.ts          operator units, merged-WS Av split and load (F16, F19)
    operatorPerformance.ts       operator performance fallback chain (F27)
    layoutMetrics.ts             computeLayoutMetrics(input): the one function the UI and optimizer call
    index.ts                     public API
    tests/                       node:test unit tests + fixtures
```

`types/` and `utils/` follow nidleweb-react (`src/types/pre-production/*.types.ts`, `src/utils/linelayout/*`). The tests use a plain `tests/` folder rather than `__tests__`, because nidleweb-react treats names containing `__` as stale files.

**Engine rules:**
- No React.
- No rounding. Round only when displaying a value.
- No `Date` or random values, so results are deterministic.
- Never throws on user data. Anything that can't be computed is `null`, together with a coded warning.

## Units

| Quantity | Unit |
|---|---|
| SMV, workload, load, cycle | minutes per piece (min/pc) |
| Available, allocated and support minutes | minutes per hour of one position (min/hr) |
| Rate, output | pieces per hour (pcs/hr) |
| MP, A.MAN, R.MAN | persons |
| Settings with a `Pct` suffix | percent 0–100 |
| Performance | ratio (1.0 = 100 % of standard) |

## Calculation specification

**Worked example:**
- Planned MP 5, Balance Tolerance 10 %, Eff 85 %, target 170/hr. Every WS has Av 60.
- op1 Shoulder Join, OVL, 0.30 → WS1.
- op2 Side Seam, OVL, 0.60 → WS2 + WS3.
- op3 Sleeve Hem, FL, 0.25 → WS4.
- op4 Label, SNLS, 0.10 → WS5.
- op5 Care Label, SNLS, 0.15 → WS5.

| # | Metric | Formula | Example |
|---|---|---|---|
| F1 | Style SMV | Σ valid OB SMV (the standard; M-SMV is not included) | 1.40 |
| F2 | Effective SMV | When the section M-SMV is valid: op.smv × M ÷ Σ section smv. Otherwise the OB SMV. | WS5 with M 0.20 → 0.08 / 0.12 |
| F3 | Pitch time (CL) | Style SMV ÷ Planned MP | 0.28 |
| F4 | Takt time | 60 ÷ target/hr | 0.3529 |
| F5 | Minimum MP | ceil(SMV × target ÷ (60 × Eff)) | 5 |
| F6 | UCL / LCL | CL × (1 ± tolerance), LCL ≥ 0 | 0.308 / 0.252 |
| F7 | Support budget | Minutes mode: ws.supMin if > 0, else Σ ref.supportMin. PCS mode: Σ pcs × effSMV. | 15 / 6 |
| F8 | Assign capacity | max(0, Av − budget) | 45 |
| F9 | Assigned allocation | capacity × effSMV ÷ Σ effSMV of the section | 24 / 36 |
| F10 | Support allocation | PCS: pcs × effSMV. Minutes: budget × effSMV share, or ref.supportMin. | 15 |
| F11 | Op rate | Σ allocated ÷ effSMV, summed over every workstation | op2 = 200 |
| F12 | Op workload | 60 ÷ rate | op2 = 0.30 |
| F13 | A.MAN | (assigned + support minutes) ÷ 60 | Σ = 5.0 |
| F14 | R.MAN | OB SMV ÷ CL | op2 = 2.1429 |
| F15 | Manpower gap | A.MAN − R.MAN | op2 = −0.1429 |
| F16 | Layout MP | Σ positions of active units (a merged group = 1). Also reported as **people**: each active unit counts ⌈positions⌉, at least 1 (`layoutPeople`) | 5 |
| F17 | Distinct operators | unique operators across active units | 5 |
| F18 | WS load | Σ (allocated × op workload) ÷ Av | 0.30 … 0.25 |
| F19 | Merged group load | Σ (member load × member Av) ÷ 60 | 0.40 (v3 shows 0.80) |
| F20 | Bottleneck | highest op workload; null if any op is unassigned | 0.30 |
| F21 | Potential output | Layout MP × 60 ÷ effective work content* | 214.29 |
| F22 | Standard-pace output (`standardPaceOutput`, formerly "actual output") | 60 ÷ bottleneck | 200 |
| F23 | Balancing loss | Potential − Actual; % = loss ÷ Potential | 14.29 = 6.67 % |
| F24 | Balance efficiency | Actual ÷ Potential × 100 | 93.33 % |
| F25 | Planned output | Actual × Eff | 170 |
| F26 | Line efficiency (IE) | output × Style SMV ÷ (Layout MP × 60) | 79.33 % at 170 |
| F27 | Performance | SMV ÷ actual CT. Uses history (≥ 30 samples), then machine skill, then 1.0. IoT records outside 0.1–2.0 are dropped as outliers; the result is clipped to 0.3–1.3 (provisional, engine 1.1.0). | 1.10 |
| F28 | Predicted rate | Σ allocated × perf ÷ effSMV | op2 = 185 |
| F29 | Predicted output | 60 ÷ predicted bottleneck × (1 − NPT%) | 175.75 at NPT 5 % |

\* **Effective work content** is Σ over operations of (allocated minutes ÷ rate). It equals Style SMV whenever no M-SMV is used. You approved this basis so that Actual can never exceed Potential. Line efficiency, R.MAN and CL stay on the standard OB SMV.

## Approved business rules
- **Q1, M-SMV:**
  - M-SMV is a total for the whole section, scaled across its operations, always from the original OB SMV.
  - 0 means no override.
  - A negative value, refs that disagree, a value above the section total, or a section whose SMV total is 0 are all ignored, with a warning.
- **Q2, potential output:** uses Layout MP. In the formulas, Planned MP only sets CL and R.MAN. It is also the reference for the manpower policy (below).
- **Manpower policy:** a layout's headcount may differ from Planned MP only within the manpower allowance (default ± 5 %). See [Manpower policy](#manpower-policy).
- **Q3, performance history:** needs at least 30 valid samples. Otherwise the operator's machine-type skill is used, then 100 %.
- **Q4, Expected NPT %:** a manual setting, default 0, accepted range 0 ≤ NPT ≤ 10 (`MAX_EXPECTED_NPT_PCT`), the same in the settings inputs, the engine and the optimizer. It is applied only in F29.
- **Combined minute rule (mandatory):** on every workstation and merged group, **Assigned + Support ≤ Available**, with Available > 0. Assigned ≤ Available and Support ≤ Available are each checked as well.
  - The check is `checkWorkstationMinutes()`, enforced inside `computeLayoutMetrics()`.
  - Assigned minutes are derived as Av − Support unless an explicit `Workstation.assignMin` is given (for example a saved layout's `assignedMinutes`). Values are never clamped or changed.
  - Violations are listed in `metrics.minuteViolations` (WS, unit, entered values, excess minutes, reasons) and raised as error warnings.
  - Operations on a failing workstation get `allocationValid = false`. Every KPI that depends on them (bottleneck, outputs, loss, efficiencies, Σ A.MAN, the affected loads) is `null`. Independent KPIs are kept: Style SMV, CL, UCL/LCL, takt, Minimum MP, R.MAN, Layout MP, operators and potential output.

## Engine 1.1.0 changes (schema v3)
- **Performance:** IoT history records outside 0.1–2.0 are dropped (`IOT_OUTLIER_DROPPED`); a resolved performance outside 0.3–1.3 is clipped (`PERFORMANCE_CLIPPED`, original kept in `clippedFrom`). Both bands are provisional constants in `lineBalancingConstants.ts`.
- **Warnings:** any balance / planned / predicted efficiency above 100 % raises `EFFICIENCY_ABOVE_100`; Layout MP (positions or people) above Planned MP raises `LAYOUT_MP_EXCEEDS_PLANNED`. Both show on the KPI strip and the AI Suggest cards.
- **OB SMV edits** are saved in the change log (`obSmvChanged`, before → after). The Review page lists every OB SMV that differs from the style's master OB before approval.
- **One skill rule** (`utils/line-balancing/skillRule.ts`) for the board and AI Suggest: a missing skill record is an error everywhere, or allowed everywhere when the run's `allowMissingSkill` rule is on.
- **Per-run rules:** the wizard's Resources step edits the provisional rules for one run; the layout keeps them. The manpower allowance is edited beside Planned MP; the other rules are under **Advanced: rules used**. The rule-sensitivity check (`optimizer/ruleSensitivity.ts`) is kept in the code but no longer shown in the UI.
- **Minimum Manpower needs a target output** (simplification Phase 3). Without one it is **not run** (status `notRun`, shown as "Not run: no target output"). It no longer uses Maximum Output's predicted output as a target, which only repeated the Maximum Output layout at several times the cost.
- **Optimality bounds:** `lowerBound` is now `outputUpperBound` (Max Output, a bound on predicted output) and `manpowerLowerBound` (Min Manpower). The Max Output badge is "proven" only when predicted output reaches its bound.
- **Still open with the business before Phase 5:** the assembly-chain part names and the assumption that a machine-skill value is a performance ratio (assumption 1 below).

## Manpower policy

Planned MP is the **reference** manpower, not a fixed value. A layout's headcount must stay within the allowed range:

> min = ⌈Planned MP × (1 − allowance)⌉, max = ⌊Planned MP × (1 + allowance)⌋

| Planned MP | Allowance | Allowed people |
|---|---|---|
| 20 | ± 5 % | 19–21 |
| 25 | ± 10 % | 23–27 |
| 5 to 19 | ± 5 % | exactly Planned MP (no flexibility below 20) |

- **One rule, one place:** the default `manpowerTolerance: 0.05` is in `DEFAULT_PROVISIONAL_RULES`; the range is computed only by `manpowerRange()` in `utils/line-balancing/manpowerPolicy.ts`. Each layout stores its allowance in its rules (schema v3, optional field).
- **What is counted:** Layout MP **(people)**: one person per active operator unit (a merged group = 1, a half-time standalone workstation = 1, unstaffed positions count). Not Layout MP (positions), and not the number of named operators.
- **Never adjusted:** no operator is ever added or removed to fit the range. Out of range is reported.
- **Manual layouts:** a headcount outside the range is an error (`MANPOWER_BELOW_POLICY` / `MANPOWER_ABOVE_POLICY`), so the layout is not feasible and cannot be approved. An empty layout is not checked. Layouts saved before this rule (no allowance stored) are not checked, so their evaluation and approval are unchanged.
- **Maximum Output** may use up to the maximum (capped by present operators). If the best layout needs fewer people than the minimum (more operators add no output, e.g. every machine of the bottleneck type is in use), it is reported with the limiting machine and the fixes (lower Planned MP, raise the allowance, add machines).
- **Minimum Manpower** searches only inside the range and never rewrites Planned MP. When the target is not met, the message names the cause: the line cannot reach the target at any headcount, the line needs fewer people than the minimum, or the target needs more than the maximum.
- **Best Skill Fit** keeps Maximum Output's station plan and headcount and the 95 % output floor. It takes the safer operator assignment only when the smallest skill margin is really larger, or equal without losing output; otherwise Maximum Output's assignment is kept.
- **Where it is edited:** the wizard's **Manpower allowance (± %)** field beside Planned MP (0–50, default 5); the allowed range updates as you type. On the board the range follows Planned MP; the allowance is fixed per layout.

## AI Suggest and settings screens (latest changes)
- **Cards:** customer target, predicted output and **Meets Target / Below Target** (the engine's own `meetsTargetOutput` test); balance efficiency with **balance loss**; the manpower policy line; Maximum Output and Best Skill Fit smallest skill margins side by side, with a plain result line when there is no improvement; a one-line summary, with the full method and optimality note under **How it was computed**.
- **No result:** the banner lists each cause and its fix, as stated by the engine.
- **Target efficiency:** a valid value below 40 % (`TARGET_EFFICIENCY_PLAUSIBLE_MIN_PCT`) shows a non-blocking "unusually low" warning in the wizard and the Settings drawer. The accepted range (more than 0, at most 100) and every formula are unchanged.
- The engine version stays **1.1.0** and the schema stays **v3**.

## AI Suggest improvement (2026-12-15)

Full report, numbers and decisions: [docs/ai-suggest-improvement/report.md](docs/ai-suggest-improvement/report.md).

- **Operator proximity (PROVISIONAL rule `mergedWorkstationMaxGap`, default 1).** One operator may run several workstations only if neighbouring ones are at most this many line positions apart; a support workstation must be as close to the nearest workstation where the supported operation is assigned. Line position = rank of the WS number (no floor-layout data yet; two-sided and U-shaped lines are not modelled). AI Suggest never proposes a violation; on the board it is a **warning** (`MERGED_WORKSTATIONS_FAR_APART`, `SUPPORT_WORKSTATION_FAR_APART`). Editable per run in the wizard (Advanced: rules used → Merged WS max gap). Layouts stored before the rule are not checked.
- **Uneven splits.** Besides equal splits, the optimizer builds "fill" splits: all stations of a long operation at the cycle, the small remainder on one more station that shares an operator with a neighbour. A remainder that finds no partner goes back to an equal split.
- **Split stations may join a merged unit** (one operator: part of a split operation + a small neighbouring operation). Support stations never join one.
- **Reclaiming idle operators.** New moves: one parallel station fewer for a split operation, two light neighbouring units under one operator, a light station absorbed into stations with spare time (flow order kept), and "free an operator and give them to the bottleneck" scored as one move.
- **Support workstations** follow the v3 board rules (nidleweb-react): same machine type (helper operations excepted), never the same operation assigned and supported on one WS, Assigned + Support ≤ Available, support minutes calculated automatically by AI Suggest (entered by hand on the board). New move: a parallel station of a split operation replaced by support minutes from a nearby lighter station. `OptimizerInput.useSupport = false` turns support off (comparison only).
- **Candidate score (Maximum Output):** inside the manpower policy → higher predicted output → fewer people (inside the policy; nearer the range when outside it) → fewer operations tied at the bottleneck (so the search does not stop when two operations share the highest workload) → higher balance efficiency → fewer workstations → fewer split / support stations. Predicted output is never traded for balance.
- **Published real boards** (basic T-shirt, polo): AI Suggest beats both on the same inputs — see [real-data-check.md](docs/ai-suggest-improvement/real-data-check.md).
- **Search:** the original construction and moves run first with the former budget (so their result is reproduced), then the new constructions and moves with the rest. `DEFAULT_MAX_EVALUATIONS` 400 → 1000, `MIN_MANPOWER_STEP_EVALUATIONS` 150 → 375. A run now takes about 0.3–1 s in the browser (was 0.1–0.5 s).
- No formula, KPI or business rule changed. Results remain **estimated**; the "proven" badges keep their former bounds.

## Assumptions and limitations
1. A machine-type skill value is treated as a performance ratio (SMV/CT). The NIDLE IoT code suggests this, but it isn't documented.
2. Several history records for the same operator and operation are combined as a sample-weighted mean. When skill records are duplicated, the first valid one is used.
3. Skill is looked up by the **operation's** machine type.
4. Inside a workstation, minutes are shared in proportion to effective SMV (the same as v3).
5. Any unassigned or zero-minute operation makes Bottleneck, Actual, Loss and Predicted output `null`, because the line can't finish a garment.
6. Support time above Av, or Assigned + Support above Av, is reported as an error, and dependent KPIs become `null`. The engine never scales a value down.
7. Merged-group load divides by 60 (F19, as approved). If a group's member Av doesn't sum to 60, a `MERGED_AV_NOT_60` warning is raised.
8. The engine (`computeLayoutMetrics`) covers only these formulas. Machine-type, precedence, inventory and training constraints are checked separately by `evaluateLayout` (Phase 2). Observed (IoT) production is not used.
9. Operator proximity uses WS numbers as line positions (provisional): it is replaced by real floor-layout positions when that data exists (see the AI Suggest improvement report).
10. A support workstation supports at most one operation in AI Suggest layouts (the board allows several).
