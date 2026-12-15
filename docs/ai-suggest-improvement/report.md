# AI Suggest improvement: report

Date 2026-12-15 · branch `feature` · **not committed**. Plan and approved decisions: [plan.md](plan.md).

**Important:** every number here comes from the **simulated** dataset. It shows how the optimizer behaves, not that layouts are ready for a real floor. Results are **estimated** (heuristic search), the proximity rule is **provisional**, and nothing is proven optimal unless a card says so.

## 1. Root causes

| Problem | Cause in the code (before) |
|---|---|
| Small operations alone (Neck Rib Join 0.15 with one operator) | Station construction only fills the open station; a different machine type opens a new one. Merging excluded split and support stations. |
| Equal splits that waste people (Collar Topstitch 0.14 + 0.14) | Splits were always `ceil(SMV ÷ C)` equal shares. Uneven splits existed only as support for the bottleneck, from the 5 lightest stations, one operation per donor. Splits made at a smaller trial cycle were never undone. |
| One operator on WS1 + WS14 | No position data at all; merging, re-pairing and regrouping paired any stations. |
| Idle operators / low balance | The score was "predicted output, then balance"; every move targeted the bottleneck operation; extra operators who added no output were kept up to the policy maximum. |

## 2. Changes

All candidates are still materialised and judged by the same `evaluateLayout` as a manual layout. No formula, KPI meaning or business rule changed.

| Area | Change |
|---|---|
| Proximity (approved, provisional) | New rule `mergedWorkstationMaxGap` (default 1 = direct neighbours), stored per layout (schema: optional field). Line position = rank of the WS number. Applies to merged units and to support workstations. Board: warning only. AI Suggest: hard filter. Editable in the wizard. |
| Uneven splits | `buildStations(..., "fill")`: stations at the cycle plus a remainder station that can share a neighbouring operator; unmatched remainders go back to equal (`equalizeStandaloneSplits`). |
| Proximity-aware merging | `relocateAndMerge`: a light station may move next to its partner when the flow order allows it (stations are moved, never added or removed). |
| Split stations in merged units (approved) | Allowed; support stations still never join a merged unit. |
| Reclaiming idle operators | New moves: unsplit, join two light neighbouring units, absorb a light station (inside its flow-order window), and "free an operator + give them to the bottleneck" as one move. Task moves may now go to any compatible station in the flow-order window, not only the next one. |
| Support WS | Rules taken from nidleweb-react (`newLineLayoutCalculations.ts`, `NewLineLayout.tsx`): same machine type (helper operations excepted), never assign and support one operation on the same WS, support minutes ≤ available minutes, assigned capacity = Av − support minutes, operation workload = SMV × 60 ÷ (assigned + support minutes). The engine already implemented these (F7–F11 + combined minute rule); no data model change was needed. Added: support proximity, nearby donors for the bottleneck, "split station → support minutes" move, `useSupport` switch for comparison. |
| Score (approved) | Inside policy → higher predicted output → fewer people → fewer operations tied at the bottleneck (added after the published-board check) → higher balance → fewer WS → fewer split / support stations. |
| Search and budget | The original construction, moves and comparison run first with the former budget, so their result is reproduced; new constructions and moves use the rest. Default budget 400 → 1000 (Min Manpower per N 150 → 375). |

### Files

- New: `src/utils/line-balancing/workstationProximity.ts`, `scripts/benchmark-ai-suggest.ts`, `src/utils/line-balancing/tests/aiSuggestImprovement/aiSuggestImprovement.test.ts`, this folder.
- Optimizer: `optimizer/objectives.ts`, `optimizer/stationBuilder.ts`, `optimizer/stationMerge.ts`, `optimizer/optimizerConstants.ts`, `optimizer/provisionalRules.ts`, `optimizer/layoutMaterializer.ts`.
- Rule plumbing: `types/pre-production/lineBalancingOptimizer.types.ts`, `types/pre-production/lineBalancing.types.ts` (2 warning codes), `schemas/line-balancing/layoutDocument.schema.ts`, `layoutConstraints.ts`, `evaluationContext.ts`, `wizard/ruleOverrides.ts`, `components/line-balancing/wizard/ResourcesStep.tsx`, `utils/app/provisionalRuleCatalog.ts`.
- Tests updated where the old optimizer's exact numbers were pinned (each change is commented in the test): `phase3/objectives`, `phase3/minManpowerPredicted`, `maxOutput/maxOutputRegroup`, `manpowerPolicy/*`, `engine110`.
- `package.json` (`bench:suggest`), `README.md`.

## 3. Before and after (Maximum Output, 75 runs, identical inputs)

`npm run bench:suggest`. 5 styles × L01, L05, L09 × Planned MP 12, 16, 20, 25, 30; target efficiency 85 %, tolerance 10 %, NPT 0 %, target = MP × 60 × 0.85 ÷ SMV. Raw results: [results/](results/).

| | Before | After, gap 1 (default) | After, gap 1, support off | After, proximity off |
|---|---|---|---|---|
| Feasible layouts | 50 | 50 | 50 | 50 |
| Predicted output vs before | — | 15 better, 20 same, 15 worse | 14 better, 16 same, 20 worse | **29 better, 21 same, 0 worse** |
| Balance efficiency min / median / max | 59.1 / 72.0 / 83.1 % | 59.1 / 73.1 / 87.7 % | 59.1 / 73.1 / 87.7 % | 61.5 / 77.0 / 89.6 % |
| Layouts ≥ 85 % balance | 0 | 2 | 2 | 13 |
| Median balance loss | 28.0 % | 26.9 % | 26.8 % | 23.0 % |
| Median idle time (1 − load ÷ bottleneck) | 28.0 % | 26.9 % | 26.8 % | 23.0 % |
| Operators below 70 % of the bottleneck (all layouts) | 434 | 375 | 390 | 299 |
| Proximity violations (gap 1) | 45 | **0** | 0 | 109 |
| Support workstations (all layouts) | 11 | 15 | 0 | 17 |
| Predicted output ≥ target | 17 | 9 | 9 | 28 |
| Hard-constraint violations | 0 | 0 | 0 | 0 |

**All 15 cases worse at gap 1 relied on far-apart merges before.** Against the same constraints the new optimizer is never worse: with proximity off, 0 of 50 are worse. With proximity on, compared with the original search plus only the proximity rule, it gave 17 better, 33 the same, 0 worse (development runs).

Median by style (gap 1 vs before):

| Style | Balance | Predicted output | Operators < 70 % |
|---|---|---|---|
| Polo Shirt | 73.1 → 79.6 % | 189.3 → 201.8 | 130 → 78 |
| T-Shirt | 76.2 → 83.3 % | 187.5 → 187.5 | 16 → 16 |
| Hoodie | 67.5 → 65.1 % | 112.3 → 116.0 | 56 → 68 |
| Trouser | 72.0 → 72.0 % | 115.0 → 115.0 | 91 → 80 |
| Jacket | 70.9 → 72.0 % | 109.1 → 109.1 | 141 → 133 |

### Support WS: disabled vs enabled (gap 1, same inputs)

Predicted output 10 better, 40 same, 0 worse. Examples: Trouser MP 20 L01 balance 66.1 → 75.8 % at the same output, operators < 70 % 11 → 6; Trouser MP 20 L05/L09 balance 65.8 → 73.1 %, < 70 % 15 → 8; T-Shirt MP 16 L09 predicted 236.8 → 244.0. Jacket MP 20: output 107.1 → 109.1, balance 73.2 → 67.5 % (output comes first). Every support WS: same machine, within its flow-order window, next to the operation, standalone operator, Assigned + Support = Available.

### The original T-shirt case (Planned MP 14, Line 01, target 200)

Predicted 222.0 pcs/hr and 76.2 % balance, as before: the line has 3 flatlock machines for 0.80 min of flatlock work, so the slowest standard station cannot go below 0.30 min. The WS1 + WS14 operator is gone (now WS1 + WS2, neighbours); Neck Rib Join no longer has its own operator.

## 4. Why 85 % is not reached in most cases (limiting factors)

1. **The proximity rule.** Most of the gain needs operators to share stations; with direct neighbours only, many pairings are impossible. Proximity off: 13 layouts ≥ 85 %; gap 1: 2.
2. **Machine stock.** Each simulated line has 3–6 flatlock, 3 DNLS, 2–5 ZZ machines. When the bottleneck's machine type is fully used, more people add nothing (T-shirt 3 FL; Trouser 3 DNLS; Hoodie OVL).
3. **Fast operators.** The objective is predicted output. A fast operator on a heavy station raises predicted output but leaves the *standard* balance low (balance efficiency is a standard-pace KPI).
4. **Small headcounts with many machine types** (12–16 people, 18–22 operations): an operator who would cover two machine types must be qualified on both and stand next to both.

## 5. Tests

`npm test`: 939 tests, 939 pass (915 before; 24 new in `aiSuggestImprovement.test.ts`: uneven splits, reclaim, illegal merges, proximity positions, board warnings, AI never violating proximity at gap 1 and 2 on all styles, proximity infeasibility reported, support arithmetic vs v3, support on / off, determinism). `npm run build` passes (strict type-check). Checked in the browser on a local production build: the rule appears in Rules & settings and the wizard; the T-shirt case above runs and opens on the board with no warnings.

## 6. Remaining limitations

- Proximity uses WS numbers as line positions (provisional). Two-sided and U-shaped lines are not modelled.
- In AI layouts a support workstation supports one operation (the board allows several); support donors are standalone operators.
- Search is heuristic; runtime rose from about 0.1–0.5 s to about 0.3–1 s per AI Suggest run.
- 25 of 75 benchmark cases still have no layout (the line can use fewer people than the policy minimum); the messages name the machine and the fix.

## 7. Data needed for real factory use

1. Real operation breakdowns (GSD/SMV), precedence and part names for 3–5 real styles, including a basic T-shirt.
2. Each line's real machine list.
3. Operator skill matrix and attendance.
4. **Floor layout per line**: workstation slots (side of the table, position along the line, or x/y in metres) to replace the provisional proximity model.
5. The IE's actual layout and achieved output for those styles, to compare against AI Suggest.

## 8. Status

| Item | Status |
|---|---|
| Uneven splits, reclaim moves, support moves | Implemented, tested; results **estimated** |
| Proximity rule | Implemented; **provisional** model until floor data exists |
| Support WS rules | Taken from nidleweb-react; engine unchanged |
| Real-floor readiness | **Not established** (simulated data only) |
