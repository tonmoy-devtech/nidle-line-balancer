# Phase 2: Simulated data, precedence and layout constraints

| | |
|---|---|
| Date | 2026-11-28 |
| Scope | Simulated master data for 5 styles · precedence inference and validation · hard layout constraints · a feasibility gate (`evaluateLayout`) |
| Not in scope | The optimizer and the UI (later phases). No approved formula or business rule was changed. |
| Result | **404 / 404 tests pass** (87 new) · type-check clean · `npm run build` ok · coverage 100 % lines / 95.25 % branches / 99.43 % functions |

## 1. Simulated dataset (`src/static-data/line-balancing/`)

All files are marked **SIMULATED DATA**, and `LINE_BALANCING_DATASET.isSimulated` is `true`. Values come from a seeded generator (`seededRandom.ts`), so they are identical on every load.

| Data | Content |
|---|---|
| `styles.ts` | Polo Shirt (18 ops), T-Shirt (12), Hoodie (20), Trouser (20), Jacket (22). Each op has part, machine type, SMV, TR flag and an explicit `dep` where the joining logic is specific. |
| `machineTypes.ts` | 9 machine types (SNLS, DNLS, OVL, FL, BTN, BH, BAR, KAN, ZZ) and 2 helper types (IRON, HELPER) |
| `lines.ts` | 12 lines; per-line machine inventory, with minimums sized for the largest style plus 0–3 extra |
| `operators.ts` | 60 operators: attendance (51 present), a primary machine skill (0.85–1.15) plus secondary and weak skills, training for TR operations, and 1 063 IoT history records (113 below 30 samples, which exercises rule Q3) |

**Coverage proven by tests:**
- every machine type has more present, skilled (≥ 0.70) operators than any style needs;
- every TR operation has at least 2 present trained operators;
- every line has enough machines for a one-op-per-WS layout of every style.

## 2. Precedence (`precedence.ts`)

The approved rule is: infer from part + sequence, and let the IE override it in Dep.

| Part of the rule | Behaviour |
|---|---|
| Feeder parts (Collar, Sleeve, Pocket …) | Each part is a chain: an op depends on the previous op of the same part |
| Assembly chain (`ASSEMBLY_PART_NAMES`: Assembly, Body Assembly, Finishing, or no part) | An op depends on the previous assembly op plus the latest op of every feeder part that hasn't joined yet |
| Explicit `dep` ("3,5", "3 5", "3;5") | Replaces inference for that op; the feeder ops it lists count as joined |
| Invalid dependencies (self, unknown seq, non-number) | `INVALID_DEPENDENCY` error, and inference is used instead |
| Cycle | `PRECEDENCE_CYCLE` error; `topologicalOrder` = null |

## 3. Layout constraints (`layoutConstraints.ts`)

Constraints are checked separately from the metrics, so the audited formulas are untouched.

| Code | Rule |
|---|---|
| `MACHINE_TYPE_MISMATCH` | An assigned op needs a machine other than the WS machine. The WS machine is the stated one, or else the first machine op's (v3 rule). `FREE_TYPES` / helper ops may join any WS. |
| `MACHINE_INVENTORY_EXCEEDED` | More WS use a machine type than the line owns |
| `PRECEDENCE_VIOLATION` | An op's first WS number is lower than the **last** WS number where one of its predecessors is done — assigned, each split share and each support WS all count (the line flows WS1 → WSn; the same WS is allowed). Engine 1.0.1; before that only the predecessor's first WS was compared. |
| `TRAINING_REQUIRED_UNQUALIFIED` | A TR op is given to an operator not trained for it |
| `SKILL_BELOW_THRESHOLD` | The operator's machine-type performance is below 0.70 (`MISSING_SKILL_DATA` is info only) |
| `MAX_OPERATIONS_PER_WORKSTATION` / `MAX_PARTS_PER_WORKSTATION` | More than 3 operations / more than 2 parts on one WS. Both limits are configurable. |

`evaluateLayout(input, context)` returns the metrics plus the constraints. `feasible` is true only when there is no error in either and no minute violation. The future "AI Suggest" must never return an infeasible layout.

## 4. Tests (`src/utils/line-balancing/tests/phase2/`)

| File | Tests | Proves |
|---|---|---|
| `simulatedDataset.test.ts` | 25 | Identity, OB integrity, acyclic precedence for all 5 styles, data coverage |
| `precedence.test.ts` | 18 | Parsing, inference, overrides, invalid deps, cycles, flow order for every style |
| `layoutConstraints.test.ts` | 23 | Every constraint type detected, plus negative cases, configurable limits, no input mutation, feasibility gate |
| `styleFeasibility.test.ts` | 21 | For **each style**, a one-op-per-WS layout with qualified present operators is feasible, every output KPI is produced, and it fits every line's inventory |

## 5. Assumptions to confirm
1. **Assembly part names:** "Assembly", "Body Assembly" and "Finishing" (and an op without a part) form the main chain. Other part names are feeders.
2. **Inference is conservative:** an assembly op waits for every feeder that hasn't joined yet. Where that is too strict, the data uses an explicit `dep`; three ops were given one (Polo seq 12, Hoodie seqs 11–13).
3. **Line order:** WS numbers are the flow order (WS1 → WSn), so a predecessor's first WS must be ≤ the op's first WS.
4. **TR meaning:** a TR operation may only be done by an operator trained for it.
5. **Skill:** checked on assigned machine ops against the operator × machine-type performance (≥ 0.70). Helper and free types are exempt.
6. **Limits:** at most 3 operations and 2 parts per WS, counting assigned and support ops together.
