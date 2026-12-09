# Phase 3: Automatic line balancing and optimization (architecture and plan)

> Status: plan written before implementation. The implementation follows it; any deviation is recorded in §8.

## 1. Principles
- **Algorithmic only.** Deterministic TypeScript running locally. No LLM, no paid or cloud AI.
- **The audited engine is the judge.** Every candidate layout is converted to a normal `LayoutInput` and scored with `evaluateLayout` (the Phase 1 metrics, the Phase 2 constraints and the minute rule). The optimizer never computes its own KPIs.
- **Never return an infeasible layout.** An alternative is returned only when `evaluateLayout(...).feasible === true`. Otherwise the result is `null`, with the reason.
- **Honest claims.** The station layout uses heuristics and local search, so it is **not** globally optimal. Operator assignment *for a fixed station layout* is solved **exactly** (bottleneck and maximin bipartite matching). A result is called "optimal" only when it meets a proven lower bound, for example Minimum Manpower equal to F5.
- **Provisional rules stay provisional.** The six Phase 2 assumptions live in one `ProvisionalRules` object. Each is labelled provisional, has a default and can be changed per call. None is hard-coded as approved.

## 2. Modules (`src/utils/line-balancing/optimizer/`)

| Module | Responsibility |
|---|---|
| `provisionalRules.ts` | `ProvisionalRules` (assembly part names, training enforcement, skill minimum, ops/parts per WS) and defaults, all labelled provisional |
| `taskGraph.ts` | Precedence graph (Phase 2), Ranked Positional Weight (RPW), successor sets |
| `stationBuilder.ts` | Builds stations for a target cycle C: precedence-ready, machine-compatible, limits, splits, inventory |
| `stationMerge.ts` | Merges light stations into one-operator groups (nidle "merged WS") when their combined load ≤ C |
| `operatorAssignment.ts` | Eligibility (present, skill, training, unused). Exact bottleneck assignment (minimise the largest predicted station CT); exact maximin skill-margin assignment. |
| `layoutMaterializer.ts` | Station plan + operators → `LayoutInput` (WS, Av minutes, merges, support refs, groups by part) |
| `localSearch.ts` | Improvement moves, each accepted only if feasible and better: shift an op, split the bottleneck op onto a spare operator, give support minutes to the bottleneck op |
| `objectives.ts` | Max Output, Min Manpower, Best Skill Fit / Lowest Risk |
| `layoutComparison.ts` | Side-by-side KPIs of the alternatives |
| `explanations.ts` | Rule-based explanations; every number comes from the plan or the engine, otherwise it's marked "unquantified" |
| ~~`whatIf.ts`~~ | **Removed (simplification Phase 1, 2026-12-09):** no screen used it. Attendance and machine scenarios are set in the wizard (step 3); settings what-if is on the Analytics page. |

## 3. Algorithms

### 3.1 Station construction for a cycle C (heuristic: station-oriented RPW, as in SALBP)
1. Compute **RPW**(op) = SMV(op) + Σ SMV of all its successors.
2. Open station k. Candidates are ops whose predecessors are all placed. Choose the highest RPW (lowest seq on ties) that:
   - fits (load + SMV ≤ C);
   - matches the station machine (free / helper ops fit anywhere);
   - keeps ≤ max ops and ≤ max parts.
3. If an op has SMV > C, it gets **k = ⌈SMV / C⌉ dedicated parallel stations** (split). Each runs 60 min, and the engine pools their rates.
4. When nothing fits, close the station and open the next one. Station numbers follow flow order, so precedence holds by construction.
5. Machine inventory is tracked; running out makes C infeasible.

### 3.2 Merging (operator groups)
Two stations become one operator unit when:
- their combined standard load ≤ C;
- each is unsplit;
- the unit has ≤ max ops and parts;
- some present operator is eligible for every machine in both.

The members' available minutes are split by SMV, summing to 60. Merges are greedy, lightest pair first.

### 3.3 Cycle search
- **SALBP-2 (Max Output / Best Fit):** binary search for the smallest C whose stations, after merging, need ≤ N operators and fit the inventory. N = Planned MP, capped by the number of eligible present operators. It's a heuristic, because station counts are not strictly monotone in C. The search verifies the chosen C, then steps up if operator assignment fails.
- **SALBP-1 (Min Manpower):** a target counts as met only when the engine's **predicted** output is ≥ the target (approved 2026-11-28; `meetsTargetOutput`). Since simplification Phase 3 (2026-12-09) it runs only with a typed target output; without one it returns status `notRun` instead of borrowing Maximum Output's predicted output.
  - First try: build at the standard cycle C = 60 × (1 − NPT) ÷ target, then merge.
  - Otherwise: run Max Output for N = predicted lower bound, +1, …, and stop at the first N that meets the target, or when extra operators are no longer used.

### 3.4 Operator assignment (exact for a fixed station layout)
- Eligible(operator, unit) requires:
  - present;
  - unused;
  - machine skill ≥ min (0.70, provisional) on every non-helper machine in the unit;
  - trained for every TR op (provisional, can be switched off).
- **Max Output:** predicted CT(unit, operator) = Σ (share × SMV ÷ performance), using engine F27 (history ≥ 30 samples → skill → 1.0). Binary-search the smallest threshold T with a perfect matching of units to eligible operators where CT ≤ T. This **minimises the largest predicted station CT exactly**.
- **Best Fit:** fit margin = smallest (machine skill − minimum) over the unit's machines. Binary-search the **largest** margin that still has a perfect matching and keeps predicted output ≥ (1 − allowed loss) × the Max Output alternative. The allowed loss is 5 % by default (provisional, configurable).

### 3.5 Local search (deterministic hill climbing; not global optimization)
Each move is materialised, scored by `evaluateLayout`, and kept only if the result is feasible and the objective improves. There are at most 200 evaluations per run.
- **Shift:** move an op from the bottleneck station to a neighbour with the same machine, if precedence allows.
- **Split:** add a parallel station for the bottleneck op when an operator is spare.
- **Support:** an unsplit station with spare time gives sup minutes to the bottleneck op (same machine, or a helper op). The minutes equalise both cycles:
  - sup = 60 × (SMV_b − k × S_s) ÷ (SMV_b + S_s)
  - rounded down to 0.1 min, which is a planning choice.

## 4. The three objectives, with numbers

**Toy style:** A (SNLS 0.30) → B (SNLS 0.20); C (OVL 0.50); B and C → D (OVL 0.25) → E (FL 0.35) → F (HELPER 0.20). SMV = 1.80.

### 4.1 Maximum Production Output (N = 6 operators)
- Lower bound C = 1.80 ÷ 6 = 0.30.
- **At C = 0.35:**
  - stations: WS1 [A 0.30], WS2–3 [C split ⌈0.50 ÷ 0.35⌉ = 2 → 0.25 each], WS4 [B 0.20], WS5 [D 0.25], WS6 [E 0.35], WS7 [F 0.20];
  - that's 7 stations, and no pair fits within 0.35 (B + F = 0.40), so it's **infeasible** for 6 operators.
- **At C = 0.40:** the same stations, but B + F = 0.40 ≤ 0.40 merges into one operator unit. That gives 6 units, so it's **feasible**.
- **Result:**
  - bottleneck 0.40 (B + F), so standard-pace output = 60 ÷ 0.40 = **150 pcs/hr**;
  - potential = 6 × 60 ÷ 1.80 = 200;
  - balance efficiency = 75 %.
- Without merging, 6 operators would only reach C = 0.50 (A + B together), i.e. 120 pcs/hr. **Merging adds +30 pcs/hr here.**

### 4.2 Minimum Manpower (approved 2026-11-28: target met only when **predicted** output ≥ target)

**Valid lower bound for predicted output:**
- N ≥ ⌈target × Σ (SMV ÷ best available performance) ÷ (60 × (1 − NPT))⌉.
- F5 assumes every operator works at Eff %, so it is shown for reference only.
- In the toy, every operator works at 100 % and NPT is 0, so predicted output = standard-pace output and the bound is ⌈target × 1.80 ÷ 60⌉.

| Target | What the optimizer does | Operators | Predicted | Lower bound | Status | F5 (reference) |
|---|---|---|---|---|---|---|
| 100 | C = 0.60: [A + B], [C], [D], [E + F] | 4 | 109.09 | ⌈3.0⌉ = 3 | gap 1, not proven | 4 |
| 120 | C = 0.50: [A + B], [C], [D + F merged], [E] | 4 | 120.00 | ⌈3.6⌉ = 4 | **proven minimum** | 5 (*F5 would wrongly say 4 operators can't do it*) |
| 150 | C = 0.40: B + F merged | 6 | 150.00 | ⌈4.5⌉ = 5 | gap 1, not proven | 6 |

### 4.3 Best Skill Fit / Lowest Risk
Two stations: S1 (SNLS 0.30) and S2 (OVL 0.40). Operators:
- P: SNLS skill 1.10 / history 1.10;
- Q: OVL skill 0.72, but S2-op history 1.20 (40 samples);
- R: OVL skill 0.95 / no history, so 0.95.

| Objective | Assignment | Bottleneck | Output | Min skill margin |
|---|---|---|---|---|
| Max Output | P → S1 (0.273), Q → S2 (0.333) | 0.333 | 180 | 0.02 (Q) |
| Best Fit, allowed loss 5 % | needs ≥ 171; R would give 142.5 | — | keeps P, Q: 180 | 0.02 |
| Best Fit, allowed loss 25 % | needs ≥ 135 → P → S1, R → S2 | 0.421 | 142.5 | **0.25** |

The trade-off is explicit: −37.5 pcs/hr in exchange for a much safer operator on S2. The threshold is a setting, not a hidden rule.

## 5. Comparison KPIs
- Total manpower; workstations; Style SMV; target cycle (C); predicted bottleneck; predicted output; balance efficiency and loss; line efficiency — all from the engine.
- **Machine utilisation** *(new Phase 3 KPI, provisional)* = Σ machine-station loads ÷ (machine stations × bottleneck) × 100. This is the share of machine time spent sewing at the line's output.
- Inventory usage (machines used ÷ owned); constraint warnings; skill fit (minimum margin, average performance, % of allocations backed by ≥ 30-sample history).

## 6. Explanations and what-if
- **Explanations, per WS:**
  - why each op is there (RPW rank, precedence ready, load vs C);
  - why that machine;
  - why that operator (eligible count, chosen performance and source, CT, and reasons others were rejected);
  - why a split, merge or support was used.
- **Diagnosis:** bottleneck op and WS, ops over UCL, idle minutes, low margins.
- **What-if (removed in simplification Phase 1; the text below describes the Phase 3 module):** operator absent or present, machine count change, target / planned MP / NPT change (re-optimise), moving an op or assigning an operator (re-evaluate only). Each returns before/after KPIs, deltas and explanation lines.

## 7. Tests
- **Unit:** RPW and graph; construction (fit, machine, limits, split, precedence, inventory); merging; matching (exact against brute force on small cases); support formula; materialiser (engine KPIs equal plan loads); each objective on the toy (the §4 numbers); explanations (numbers trace to metrics); what-if deltas (removed with the module).
- **Integration:** 5 styles × 3 objectives → every returned layout is `feasible`; determinism; never infeasible under absence or inventory changes (returns `null` with a reason instead); Min Manpower ≥ F5 lower bound; Max Output ≥ the Phase 2 one-op-per-WS baseline at the same manpower.

## 8. Implementation notes and deviations (2026-11-28)

**Status:**
- 485 / 485 tests pass, 81 of them new in Phase 3;
- `tsc -b` clean; `npm run build` ok; `npm run dev` ok;
- coverage across all files: 98.5 % lines, 88.5 % branches, 98.9 % functions.

### 8.1 Changes from the plan, each verified by tests
| # | Change | Why |
|---|---|---|
| 1 | **Multi-start** (§3.3). Besides the searched cycle C\*, six larger cycles (C\* × 1.03 … 1.18) are built, each is improved by local search, and the best *predicted* output wins. | The search minimises the *standard* cycle, but the objective is *predicted* output with real operators. On the simulated styles this gave Jacket +33 %, Trouser +29 %, Polo +14 % predicted output. |
| 2 | **New local-search moves:** isolate any op off the bottleneck station onto a spare operator; re-merge (unmerge the bottleneck's merged unit and merge a different light pair). | Without them, local search accepted **0 moves** on every style. With them, Hoodie went 103.6 → 115.1 pcs/hr. |
| 3 | **Min Manpower falls back to SALBP-1 via repeated SALBP-2.** It runs Max Output for N = F5 lower bound, +1, … and keeps the first N whose planned output meets the target. | Direct construction at C = 60 × Eff ÷ target can run out of machines (Hoodie: 9 OVL). Max Output can still reach that cycle with support minutes. |
| 4 | **Merge limits are per WS**, not per unit. | That is what the Phase 2 constraint checks. A per-unit limit would be a new, unapproved rule. |
| 5 | **Machine utilisation** uses machine *busy* time per piece: Σ effective SMV × (entry rate ÷ op rate). | The engine's per-member load overstates merged stations. |
| 6 | **Operator assignment cycle** = unit load ÷ the operator's slowest performance on the unit's ops. This is **exact** for unsplit units (it equals the engine's F12/F28) and a **conservative upper bound** for split ops (the engine pools them). | It makes the matching criterion match the engine. |
| 7 | A "backfill" construction rule was added and then **removed**. | Coverage showed it never ran, and analysis proved it can't under station-oriented construction: an op that could backfill would already have joined that station while it was open. |
| 8 | The default evaluation budget is 400 per run; each Min Manpower step gets 150. | Keeps runtime at 50–600 ms for all three alternatives on 12–22 operations. |

### 8.2 Results on the simulated data
Line L01, target 100 pcs/hr, Eff 85 %, NPT 5 %, planned MP = number of operations.

| Style (ops) | Objective | MP | Std output | Predicted | Balance eff. | Min skill margin |
|---|---|---|---|---|---|---|
| Polo (18) | Max Output | 18 | 133.3 | 132.6 | 70.4 % | 0.27 |
| | Min Manpower | 16 | 120.0 | 102.7 | 71.3 % | 0.18 |
| | Best Fit | 18 | 133.3 | 132.6 | 70.4 % | 0.28 |
| T-Shirt (12) | Max Output | 12 | 171.4 | 178.1 | 76.2 % | 0.20 |
| | Min Manpower | 8 | 120.0 | 126.5 | 80.0 % | 0.31 |
| | Best Fit | 12 | 171.4 | 177.5 | 76.2 % | 0.24 |
| Hoodie (20) | Max Output | 19 | 120.0 | 115.1 | 68.2 % | 0.24 |
| | Min Manpower | 19 | 120.0 | 115.1 | 68.2 % | 0.24 |
| | Best Fit | 19 | 120.0 | 110.6 | 68.2 % | 0.24 |
| Trouser (20) | Max Output | 19 | 109.1 | 116.5 | 66.1 % | 0.16 |
| | Min Manpower | 19 | 120.0 | 87.9 | 72.7 % | 0.03 |
| | Best Fit | 19 | 109.1 | 113.7 | 66.1 % | 0.22 |
| Jacket (22) | Max Output | 22 | 92.3 | 103.6 | 64.5 % | 0.23 |
| | Min Manpower | 26 | 120.0 | 114.0 | 70.9 % | 0.18 |
| | Best Fit | 22 | 92.3 | 103.0 | 64.5 % | 0.24 |

**Notes:**
- None of these is claimed optimal: the station plan is heuristic.
- The toy example in §4 reproduces exactly: 150 pcs/hr for Max Output; Min Manpower 4 / 4 (proven) / 6 for targets 100 / 120 / 150 (predicted basis, §4.2).
- The Min Manpower rows in this table were measured with the earlier planned-output rule; see §8.3 for the results under the approved predicted-output rule.

### 8.3 Decisions
1. **Min Manpower target basis: decided 2026-11-28.** The target is met only when **predicted** output ≥ target.
   - **The old Trouser layout is now rejected:** 19 operators, planned 102.00, predicted 87.89, so `meetsTargetOutput` = false. That is the regression test.
   - **The new Trouser result is 15 operators,** predicted 107.89 ≥ 100. It needs fewer operators, because these operators work above the 85 % planning efficiency. The bound is 11, so it is reported as a gap of 4, not proven minimal.
   - **"Proven minimum" now uses the predicted-output lower bound** (§4.2). An unreachable target returns "not achievable with the available resources" plus the best predicted output found. For example, Trouser at 200 → best 116.53 with 22 operators.
   - **Results at target 100 (L01, NPT 5 %):**

     | Style | Operators | Predicted | Lower bound |
     |---|---|---|---|
     | Polo | 12 | 101.9 | 9 |
     | T-Shirt | 8 | 126.5 | 5 |
     | Hoodie | 13 | 103.1 | 11 |
     | Trouser | 15 | 107.9 | 11 |
     | Jacket | 21 | 100.6 | 15 |

     All are gaps, none proven. These replace the Min Manpower rows in §8.2, which used planned output.
2. **N1: done.** `actualOutput` is now `standardPaceOutput` everywhere. Observed IoT output stays a separate, future measure.
3. **Best Fit allowed output loss:** 5 % is a provisional default.
4. **Machine utilisation** is a new KPI, labelled provisional.

### 8.4 Known limitations
- **Split operations get dedicated stations.** A half-operation can't share a station with another operation, because the engine allocates station minutes by SMV share, not by the plan's share.
- **Support** is only given *to* operations on dedicated stations, and only *from* single-station units, one support op per station. Minutes are planned in steps of 0.1.
- **What-if** did not lock workstations or operators (module removed in simplification Phase 1).
- **Observed IoT output** is not used; it belongs to a later phase.
- All six Phase 2 assumptions remain **provisional** (`ProvisionalRules`, configurable per call).
