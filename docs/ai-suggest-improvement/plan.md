# AI Suggest improvement: workload balancing, operator proximity, line balancing

Status: **approved and implemented** (decisions in §4 answered 2026-12-15: provisional flow-order gap 1, warning on the board, fewer people when they add no output, split stations may join merged units). Results: [report.md](report.md). Branch `feature`, working tree clean at the start (one unrelated stash on `development`, left alone).

All numbers below are from the **simulated** dataset. They show how the optimizer behaves; they say nothing about real-floor readiness.

## 1. Baseline (current optimizer)

Same inputs for every run: target efficiency 85 %, balance tolerance 10 %, NPT 0 %, default provisional rules, target = Planned MP × 60 × 0.85 ÷ Style SMV. 5 styles × lines L01, L05, L09 × Planned MP 12, 16, 20, 25, 30 = 75 Maximum Output runs.

| Measure | Result |
|---|---|
| Feasible layouts | 50 of 75 (the other 25: "this line can use only N people", below the manpower policy minimum) |
| Balance efficiency | min 59.1 %, median 72.0 %, max 83.1 %; **0 of 50 reach 85 %** |
| Optimistic ceiling ≥ 85 % (machines and qualified operators per machine type, fluid split) | 50 of 50. Machine stock does not rule out 85 % in any case. The ceiling ignores whole-operation and precedence limits, so it is an upper bound, not a promise. |
| Merged operator units spanning more than one workstation number | 45 |
| Predicted output ≥ target | 17 of 50 |

Reproduced examples:
- **T-shirt, Planned MP 14, L01:** one operator runs WS1 (Main Label) and WS14 (Care Label). Neck Rib Join (0.15 min) has its own operator at 50 % of the bottleneck.
- **Polo, Planned MP 25:** Collar Topstitch (0.28) is split 0.14 + 0.14 and Shoulder Join (0.30) 0.15 + 0.15, while the bottleneck stays at 0.30. Those 2 extra people add no output. The layout uses 26 people, the policy maximum.
- **Jacket, Planned MP 25, L09:** balance efficiency 59.1 %. 21 of 26 operators work below 70 % of the bottleneck.

## 2. Root causes (from the code)

### Workload balancing
1. **Construction only fills the open station** (`stationBuilder.ts`). When the next operation by Ranked Positional Weight needs another machine type, a new station opens. It never looks back at an earlier station of the same machine. Alternating OVL / FL / SNLS operations therefore produce many single-operation stations.
2. **Splits are always equal** (`buildStations`: `ceil(smv / C)` stations at `1/count` each; `moveExtraSplit` the same). An uneven split exists only through `moveSupport`. That move is tried only for the current predicted bottleneck, only from the 5 lightest single-station donors, and a donor can support only one operation.
3. **Split and support stations can never join a merged unit** (`stationMerge.ts`, `moveRemerge`, `searchRegroup`). A 0.15 operation cannot be paired with half of a split operation, even though the engine and the board accept that layout.

### Operator proximity
4. **No physical position exists anywhere.** Workstation has only `no`. Lines, master data and the layout schema have no coordinates, slots, sides or distances. `mergeUnits` pairs the lightest qualifying units, and regrouping and re-pairing pick any stations, so far-apart pairs are normal.

### Line balancing and idle time
5. **The objective is predicted output only, with balance efficiency as a tie-break.** The local search stops when the predicted bottleneck cannot be relieved. Splits made by construction at a smaller cycle are never undone, so their operators stay idle (the Polo 0.14 + 0.14 example).
6. **Every move targets the bottleneck operation.** No move frees an operator from a non-bottleneck split, absorbs a small operation into a neighbour, or reuses a freed operator elsewhere. `moveAbsorb` exists but only Minimum Manpower uses it.
7. **Maximum Output always uses up to the policy maximum** (e.g. 26 at Planned MP 25) when the extra person adds no output. Potential output grows with each person, so balance efficiency falls.

## 3. Proposed changes (incremental, each tested on its own)

All candidates stay scored by the same `evaluateLayout` (engine, constraints, minute rule). No formula, KPI meaning, rule or objective is removed or changed.

**Step A: Benchmark and scenario tests (no behaviour change).**
- `scripts/benchmark-ai-suggest.ts` and `npm run bench:suggest` reproduce the baseline table above. The output covers standard and predicted bottleneck and output, balance efficiency and loss, predicted line efficiency, utilization and operators below 70 %, workstation count, split and merged operations, proximity violations, warnings and feasibility.
- The baseline is saved so every later step is compared on identical inputs.

**Step B: Reclaim idle operators (balancing, no new rule).**
- New move "unsplit": k parallel stations of a non-bottleneck operation become k − 1 when the new load stays ≤ the current predicted bottleneck. This frees one operator.
- Reuse `moveAbsorb` in Maximum Output: absorb a small single-operation station into a compatible station of the same machine within the precedence window, when that does not raise the bottleneck.
- A freed operator then goes to the bottleneck (extra split or support), or is dropped (see decision 3).

**Step C: Smarter merging and uneven splits.**
- Let a merged unit contain one split or support station. This is already valid in the engine and on the board. Operator qualification (machine, skill, training) is still checked by `canStaff` and the exact assignment.
- Generalised support (uneven split): any station with slack, not only the 5 lightest, may give support minutes to a same-machine operation inside its precedence window. This applies to non-bottleneck operations too, when it frees a split station. It is accepted only if the candidate is strictly better (see the score below), so support is never added for nothing.
- Traceability is unchanged: split stations keep `split {seq, index, count}`, support keeps `support {seq, minutes}`, and the engine reports `assignedWsNos` / `supportWsNos` per operation.

**Step D: Operator proximity.** Needs decisions 1 and 2 first.

**Candidate score (lexicographic, replaces "predicted output, then balance"):**
1. Higher predicted output. Must be equal or better: no output is traded for balance.
2. Fewer people (only within the policy range, see decision 3).
3. Fewer proximity violations (when a proximity rule is on).
4. Higher balance efficiency.
5. Fewer workstations, then fewer split and support stations.

The method stays labelled **estimated, not proven optimal**. Maximum Output keeps its existing upper-bound check for the "proven" badge.

## 4. Decisions needed before Step D (and one for Step B)

1. **Proximity data.** No coordinates exist. Options:
   - (a) Real floor layout per line. This needs a data model: per line, workstation slots with position (side, index along the line, or x/y in metres) and an optional walking-distance override. A layout workstation is then placed on a slot.
   - (b) A provisional adjacency model now, clearly labelled. An operator may run two workstations only if their flow positions differ by at most *g*. Limitation: on a two-sided or U-shaped line, WS1 and WS14 can actually be close (opposite sides), and neighbours by number can be far apart. It must be replaced by (a) when real layouts exist.
2. **Enforcement.** AI Suggest treats the rule as hard (never proposes a violation). On the board it is either a **warning** (layout stays approvable) or an **error** (blocks approval). The same validation function checks both manual and AI layouts.
3. **Headcount in Maximum Output.** When people inside the allowance add no predicted output, should Maximum Output use fewer, down to the policy minimum? This raises balance efficiency without losing output. Today it uses up to the maximum.

## 5. Not in scope / unchanged

Business formulas F1–F29, the minute rule, the manpower policy range, skill / training / missing-skill rules, NPT, the three objectives and their meaning, the UI (except showing the new proximity rule if approved). Nothing is committed or pushed.
