# Phase 1 Calculation Engine: Technical Audit Report

> **N1 (2026-11-28):** the F22 field and function `actualOutput` are now named `standardPaceOutput`. The formula is unchanged (60 ÷ bottleneck workload). In this report, "Actual" / "Actual output" means this standard-pace output. It does **not** mean output observed by IoT, which stays a separate, future measure.

| | |
|---|---|
| Project | `nidle-line-balancer` (separate from nidleweb-react, same stack and folder conventions) |
| Scope | Calculation engine F1–F29 and business rules Q1–Q4. No UI, no optimizer. |
| Engine | `src/utils/line-balancing/*` · types `src/types/pre-production/lineBalancing.types.ts` |
| Method | Hand derivation + an **independent exact-arithmetic oracle** + engine output, compared three ways |
| Result | **29/29 formulas PASS · 4/4 rules PASS · combined minute rule PASS · 317/317 tests pass**. P2 resolved by the combined minute rule (§12). One naming decision open (N1). |

---

## 1. Executive summary

Every formula was checked in three independent ways:
1. a value derived by hand as an exact fraction;
2. a separately written oracle that recomputes each formula from the raw inputs using **exact rational arithmetic** (BigInt fractions). It shares no code with the engine;
3. the engine's floating-point output.

All 56 numeric checks across the 29 formulas agree. The oracle matched the hand derivation **exactly** in every case, and the engine was within **3.6 ULP** (largest relative error 8.05 × 10⁻¹⁶).

Three complete garment lines (simple, parallel, and merged + support + performance) were compared field by field: every operation, workstation, merged unit and KPI. Eleven cross-formula consistency rules were also checked on each line.

The audit found **five defects**, all in input handling rather than the approved formulas:
- **P1 (high):** duplicate or invalid workstation numbers silently dropped and double-counted operations.
- **P3 (medium):** fractional IoT sample counts were accepted as history.
- **P4 (low):** idle minutes on an empty merged-group member had no warning.
- **P5 (low):** results depended on input row order in the last decimal place.
- **P6 (info):** one piece of dead code.

All five are fixed and each has a regression test.

**One item needs your decision (P2):** when support time exceeds a workstation's available minutes, the engine raises an error but still returns KPIs. It is flagged, not silent, but the KPIs include "phantom" minutes.

**No approved formula or business rule was changed.**

---

## 2. Verification of all 29 formulas

The scenarios are defined in `tests/audit/auditScenarios.ts`:
- **S1:** T-shirt, 7 ops on 6 WS, no parallel operations. MP 6, Eff 80 %, target 120.
- **S2:** Polo, 5 ops on 8 WS with three split operations. MP 8, Eff 85 %, target 160.
- **S3:** Hoodie, merged WS4+5, WS3 gives 10 support minutes, mixed operator performance. Planned MP 6, NPT 5 %.

Tests live in `tests/audit/formulaVerification.test.ts`; test names follow `"F<n> <name> — <check>"`. In the table, "Exact" is the hand-derived fraction, which the oracle reproduced exactly. "Engine" is the raw engine output. "Rel. err" = |engine − exact| ÷ max(1, |exact|).

| ID | Formula and implementation | Source (file › function) | Manual derivation | Exact | Engine | Rel. err | Status |
|---|---|---|---|---|---|---|---|
| F1 | Style SMV = Σ valid OB SMV | lineBalancingCalculations › styleSmv | S1: .35+.40+.30+.45+.50+.20+.20 | 12/5 = 2.40 | 2.4000000000000004 | 1.9e-16 | PASS |
| F2 | effSMV = smv × M ÷ Σ section smv (0 < M ≤ Σ) | workstationAllocation › resolveSection → scaleSectionSmv | S1 WS6 0.20+0.20, M 0.30 → 0.20×0.30/0.40 | 3/20 = 0.15 (Σ = 0.30; OB stays 0.20) | 0.15 / 0.3 / 0.2 | 0 | PASS |
| F3 | Pitch (CL) = SMV ÷ planned MP | lineBalancingCalculations › pitchTime | S1 2.40/6 · S3 1.70/6 | 2/5 · 17/60 | 0.4000000000000001 · 0.28333333333333327 | 1.1e-16 | PASS |
| F4 | Takt = 60 ÷ target | › taktTime | S1 60/120 · S2 60/160 | 1/2 · 3/8 | 0.5 · 0.375 | 0 | PASS |
| F5 | Min MP = ceil(SMV × target ÷ (60 × Eff)) | › minimumManpower | S1 288/48 = 6.000 (exact-integer boundary) · S2 384/51 = 7.53 | 6 · 8 | 6 · 8 | 0 | PASS |
| F6 | UCL/LCL = CL × (1 ± tol) | › controlLimits | S1 0.40×1.1, ×0.9 · S3 17/60×1.15, ×0.85 | 11/25, 9/25 · 391/1200, 289/1200 | 0.4400000000000001, 0.3600000000000001 · 0.32583…25, 0.24083…26 | ≤ 1.1e-16 | PASS |
| F7 | Support budget (minutes: supMin, else Σ ref.supportMin; PCS: Σ pcs × effSMV) | workstationAllocation › allocateWorkstation | S3 WS3 supMin 10 | 10 | 10 | 0 | PASS |
| F8 | Assign capacity = max(0, Av − budget) | › allocateWorkstation | S3 WS3 60−10 · S1 WS1 60−0 | 50 · 60 | 50 · 60 | 0 | PASS |
| F9 | Assigned alloc = capacity × effSMV ÷ Σ effSMV | › allocateWorkstation | S1 WS6 60×0.20/0.40 · S3 WS4 22.5×0.15/0.15 | 30 · 45/2 | 30 · 22.5 | 0 | PASS |
| F10 | Support alloc (minutes share / ref minutes / pcs × effSMV) | › allocateWorkstation | S3 WS3 → Thread Trim: whole budget | 10 | 10 | 0 | PASS |
| F11 | Op rate = Σ alloc ÷ effSMV | layoutMetrics › computeLayoutMetrics | S2 Sleeve 60/0.7 × 2 · S3 Trim 37.5/0.25 + 10/0.25 | 1200/7 · 190 | 171.42857142857147 · 190 | 1.7e-16 | PASS |
| F12 | Workload = 60 ÷ rate | lineBalancingCalculations › workloadFromRate | 60/(1200/7) · 60/190 | 7/20 · 6/19 | 0.3499999999999999 · 0.3157894736842105 | 5.6e-17 | PASS |
| F13 | A.MAN = (assign + support min) ÷ 60 | › allocatedManpower | S3 Trim (37.5+10)/60 · S3 Σ | 19/24 · 5 | 0.7916666666666666 · 5 | 0 | PASS |
| F14 | R.MAN = OB SMV ÷ CL | › requiredManpower | S2 Collar 0.55/0.30 · S2 Σ | 11/6 · 8 | 1.833333333333334 · 8.000000000000002 | 2.4e-16 | PASS |
| F15 | Gap = A.MAN − R.MAN | › manpowerGap | S2 Collar 2 − 11/6 · Sleeve 2 − 7/3 | 1/6 · −1/3 | 0.16666666666666585 · −0.3333333333333335 | **8.0e-16** (subtraction) | PASS |
| F16 | Layout MP = Σ unit Av ÷ 60 (merged = 1 unit) | layoutMetrics › computeLayoutMetrics | S3: 1+1+1+(22.5+37.5)/60+1 · S2 8 | 5 · 8 | 5 · 8 | 0 | PASS |
| F17 | Distinct operators | › computeLayoutMetrics | S3 A, B, C, D (×2 WS), E | 5 | 5 | 0 | PASS |
| F18 | WS load = Σ(alloc × op workload) ÷ Av | layoutMetrics › weightedLoad | S3 WS3 (50×0.36 + 10×6/19)/60 · S1 WS6 | 67/190 · 2/5 | 0.35263157894736846 · 0.4 | 5.6e-17 | PASS |
| F19 | Merged load = Σ(member load × Av) ÷ 60 | workstationMerge › mergedGroupLoad | (0.40×22.5 + 6/19×37.5)/60 | 33/95 | 0.34736842105263155 | 0 | PASS |
| F20 | Bottleneck = max op workload | layoutMetrics › maxOrNull | S2 max(.30,.275,.25,.35,.30) · S3 0.40 | 7/20 · 2/5 | 0.3499999999999999 · 0.4 | 5.6e-17 | PASS |
| F21 | Potential = Layout MP × 60 ÷ effective work content | lineBalancingCalculations › potentialOutput | S3 5×60/1.70 · S1 6×60/2.40 | 3000/17 · 150 | 176.47058823529414 · 149.99999999999997 | 1.9e-16 | PASS |
| F22 | Actual = 60 ÷ bottleneck | › standardPaceOutput | S2 60/0.35 · S3 60/0.40 | 1200/7 · 150 | 171.42857142857147 · 150 | 1.7e-16 | PASS |
| F23 | Loss = Potential − Actual; % = ÷ Potential | › balancingLoss | S2 200 − 1200/7; (200/7)/200 | 200/7 · 100/7 % | 28.571428571428584 · 14.285714285714288 | 3.7e-16 | PASS |
| F24 | Balance eff = Actual ÷ Potential × 100 | › balanceEfficiency | S3 150/(3000/17) · S2 (1200/7)/200 | 85 · 600/7 | 84.99999999999999 · 85.71428571428571 | 1.7e-16 | PASS |
| F25 | Planned = Actual × Eff | › plannedOutput | S2 1200/7 × 0.85 · S1 120 × 0.80 | 1020/7 · 96 | 145.71428571428575 · 96 | 2.0e-16 | PASS |
| F26 | Line eff = out × SMV ÷ (Layout MP × 60) × 100 | › lineEfficiency | S2 (1020/7 × 2.4)/480 · S3 114 × 1.7/300 | 510/7 · 323/5 | 72.85714285714285 · 64.6 | 2.0e-16 | PASS |
| F27 | Performance: history ≥ 30 → skill → 1.0 | operatorPerformance › resolvePerformance | A 120 samples → 1.05 · B 12 → OVL 0.90 · E none → 1.0 | 21/20 · 9/10 · 1 | 1.05 · 0.9 · 1 | 0 | PASS |
| F28 | Predicted rate = Σ alloc × perf ÷ effSMV | layoutMetrics › computeLayoutMetrics | Hood 60×1.05/0.6 + 60×0.9/0.6 · Trim 37.5×0.8/0.25 + 10/0.25 | 195 · 160 | 195 · 160 | 0 | PASS |
| F29 | Predicted = 60 ÷ predicted bottleneck × (1 − NPT) | › predictedOutput | Drawcord 22.5×0.8/0.15 = 120 → ×0.95 | 114 | 114 | 0 | PASS |

**Units check:**
- min/pc × pcs/hr = min/hr
- (min/pc × pcs/hr) ÷ (min/hr) = persons
- min/hr ÷ min/pc = pcs/hr

All 29 formulas are dimensionally consistent. Percent inputs are divided by 100 exactly once, inside the formula that uses them.

---

## 3. The four business rules

| Rule | What was verified | Evidence (`tests/audit/auditEdgeCases.test.ts`) | Status |
|---|---|---|---|
| **Q1 M-SMV** | Proportional split 0.10/0.15, M 0.20 → 0.08/0.12 with Σ = 0.20. The OB SMV and the input are not changed. Editing 0.20 then 0.18 gives a result identical to a fresh 0.18 (no compounding). M below the original is accepted; M above it is rejected with a warning. A zero-SMV section and a negative M are handled safely. Split op with M on one station: 60/0.40 + 60/0.60 = 250. | "Business rule Q1 — section M-SMV", "Gap closure" | **PASS** |
| **Q2 Layout MP** | Planned 6 and Layout 5 are kept as separate fields. Potential = 300/1.4 = 214.29, not 360/1.4 = 257.14. Potential, standard-pace actual, planned and predicted outputs are four separate fields; observed (IoT) output is deliberately not computed in Phase 1. | "Business rule Q2" | **PASS** (see N1) |
| **Q3 Performance** | Sample counts 0, 1 and 29 fall back to machine skill; 30, 31 and 500 use history. No data at all gives standard 1.0. Records of 15 + 15 combine to history with a weighted mean of 1.1. NaN, negative, infinite and **fractional** counts and invalid performance values are not counted. The source and sample count are returned with each value. | "Business rule Q3" | **PASS** (after fix P3) |
| **Q4 NPT** | The default is 0. 0 and 99.9 are accepted; 100, −0.1, NaN and ∞ are rejected with a warning and the default is used. At 8 % NPT, predicted = 184. Actual, planned and balance efficiency are unchanged, and predicted line efficiency deducts NPT exactly once. | "Business rule Q4" | **PASS** |

---

## 4. Numerical accuracy

| Measure | Result |
|---|---|
| Checks | 56 (29 formulas) plus every field of 3 scenarios against the exact oracle (`auditScenarios.test.ts`) |
| Largest relative error | **8.05 × 10⁻¹⁶ ≈ 3.6 ULP** (F15: subtracting two nearly equal values) |
| Test tolerance | 1 × 10⁻¹² relative (more than 1 000× the worst observed error) |
| Rounding | None inside the engine. Values such as `2.4000000000000004` or `8.000000000000002` are expected float output; the UI must round only for display. |
| Boundary behaviour | A workload exactly at UCL counts as "within" despite float noise (EPSILON guard). F5 at an exact integer (288/48 = 6) does not round up to 7. |
| Order independence | Inputs with OB rows, WS order and section refs all reversed give **bit-identical** KPIs (after fix P5). |
| Determinism | Ten repeated runs give deep-equal results. The input is never mutated. |

---

## 5. Edge cases and failure scenarios

| Case | Engine behaviour | Status |
|---|---|---|
| Zero / missing / negative SMV | `INVALID_SMV` (error); the op is excluded from Style SMV and the flow | PASS |
| Zero planned MP | CL, UCL/LCL and R.MAN are `null`; `INVALID_PLANNED_MP` | PASS |
| Zero layout MP (no WS) | Potential and actual are `null`, never Infinity | PASS |
| Missing operator | `UNSTAFFED_POSITION`; performance standard 1.0; still counted as a position | PASS |
| Unavailable operator | `OPERATOR_UNAVAILABLE` (error) | PASS |
| Zero available minutes | `INVALID_AVAILABLE_MINUTES` + `ZERO_ALLOCATION`; outputs `null` | PASS |
| Support > available | `SUPPORT_EXCEEDS_AVAILABLE` + `WORKSTATION_MINUTES_EXCEED_AVAILABLE` (errors); dependent KPIs `null` (§12) | PASS (P2 resolved) |
| M-SMV greater / lower than original | Greater: rejected with a warning. Lower: scaled. | PASS |
| Several ops in one section | Proportional split (S1 WS6, S3 WS3) | PASS |
| Merged workstations | One position, one operator, time-weighted load (S3) | PASS |
| Parallel / split operations | Rates pooled, no double count (S2) | PASS |
| Missing machine compatibility | Not checked by Phase 1. Machine-type constraints are Phase 2 scope (`FREE_TYPES` already ported). | NOT TESTED (out of scope) |
| Missing skill data | Falls back to standard 1.0 | PASS |
| Invalid skill records | `INVALID_PERFORMANCE`, record ignored | PASS |
| Invalid efficiency (0, 101, −5, NaN) | `INVALID_EFFICIENCY`; Min MP, planned output and planned line efficiency `null` | PASS |
| Invalid NPT | `INVALID_NPT`; default 0 used | PASS |
| Decimal precision (0.1 + 0.2) | Raw float kept; error ≤ 1e-12 | PASS |
| Empty OB | `EMPTY_OB`; every KPI finite or `null` | PASS |
| Duplicate seq / duplicate DB id | `DUPLICATE_SEQUENCE` (first kept) / harmless (identity is seq) | PASS |
| Duplicate / invalid WS number | `DUPLICATE_WORKSTATION_NUMBER` / `INVALID_WORKSTATION_NUMBER` | PASS (fix P1) |
| Repeated identical input | Deep-equal output | PASS |

---

## 6. Cross-formula consistency

Each rule below was checked on all three scenarios (`auditScenarios.test.ts`).

| Consistency rule | S1 | S2 | S3 |
|---|---|---|---|
| Style SMV = Σ operation SMVs | ✓ | ✓ | ✓ |
| Per WS: Σ support = budget; assigned + support = Av; capacity = Av − budget | ✓ | ✓ | ✓ (WS3 50 + 10 = 60) |
| Σ A.MAN = Layout MP and Σ R.MAN = Planned MP (same minutes/60 basis) | 6 = 6, 6 = 6 | 8 = 8, 8 = 8 | 5 = 5, 6 = 6 |
| workload × rate = 60 for every op; op rate = Σ station rates (no double count) | ✓ | ✓ | ✓ |
| Bottleneck = slowest op; no WS or unit load exceeds it | ✓ | ✓ | ✓ |
| Actual = 60/bottleneck ≤ Potential; loss % + balance efficiency = 100 | ✓ | ✓ | ✓ |
| Line efficiency = balance efficiency × Eff %, and the two stay separate numbers | 64 = 80 × 0.8 | 72.86 = 85.71 × 0.85 | 68 = 85 × 0.8 |
| Predicted = 60/predicted bottleneck × (1 − NPT); predicted line efficiency uses Layout MP | ✓ | ✓ | 114 · 64.6 % |
| Merged group = one position and one operator | n/a | n/a | ✓ |
| Engine equals the exact oracle for every op, WS, entry (effSMV, performance and source) and KPI | ✓ | ✓ | ✓ |

**Scenario inputs and resulting KPIs:**

| KPI | S1 simple | S2 parallel | S3 merged + support + performance |
|---|---|---|---|
| Planned MP / Layout MP | 6 / 6 | 8 / 8 | 6 / **5** |
| Style SMV | 2.40 | 2.40 | 1.70 |
| CL / UCL / LCL | 0.40 / 0.44 / 0.36 | 0.30 / 0.33 / 0.27 | 0.2833 / 0.3258 / 0.2408 |
| Takt / Min MP | 0.50 / 6 | 0.375 / 8 | — (no target) |
| Bottleneck | 0.50 (Side Seam) | 0.35 (Sleeve Attach, 2 WS) | 0.40 (Drawcord, Side Seam) |
| Potential / Actual | 150 / 120 | 200 / 171.43 | 176.47 / 150 |
| Balancing loss | 30 (20 %) | 28.57 (14.29 %) | 26.47 (15 %) |
| Balance efficiency | 80 % | 85.71 % | 85 % |
| Planned output / line efficiency | 96 / 64 % | 145.71 / 72.86 % | 120 / 68 % |
| Predicted output / line efficiency | 120 / 80 % | 171.43 / 85.71 % | **114** / 64.6 % (Drawcord at 0.80 performance becomes the real bottleneck) |
| Σ A.MAN / Σ R.MAN | 6 / 6 | 8 / 8 | 5 / 6 |

---

## 7. Test coverage

| Item | Result |
|---|---|
| Unit tests | **317 total · 317 passed · 0 failed · 0 skipped · 0 todo** (50 suites), including the §12 addendum; 275 at the time of the original audit |
| By file | layoutMetrics 47 · lineBalancingCalculations 41 · mergeAndPerformance 15 · workstationAllocation 23 · workstationMinuteRule 42 · audit/formulaVerification 57 · audit/auditScenarios 39 · audit/auditEdgeCases 53 |
| Formula coverage | **29/29**, each checked three ways |
| Business-rule coverage | **4/4** |
| Edge cases | 21 of 22 requested cases (machine compatibility is Phase 2) |
| Integration scenarios | 3 complete lines × 13 checks |
| Code coverage (`npm run test:coverage`) | **100 % lines · 95.28 % branches · 99.10 % functions** (after §12; 95.91 / 99.01 before) |
| Type-check | `tsc --noEmit` strict: 0 errors |

**Formulas that had only basic tests before the audit:**
- F16 / F13 with a part-time standalone position (Av 45 → 0.75 person);
- F11 / F12 for a split op with M-SMV on one station only.

Both now have dedicated tests ("Gap closure"). The uncovered branches that remain are defensive `?? fallback` paths for impossible states, such as a missing map entry after validation.

---

## 8. Issues found and fixes

| ID | Severity | Problem | Affected | Cause | Fix | Regression test |
|---|---|---|---|---|---|---|
| P1 | **High** | Two WS with the same number: the first WS's ops vanished, another op was double-counted (rate 480 instead of 240), and the warnings blamed the wrong things | F9–F22 via `layoutMetrics.ts` | WS number is the identity key for maps and merges, but it was never validated | Reject invalid (non-positive-integer) and duplicate WS numbers with error warnings; the first one wins | "P1: duplicate WS number…", "P1: invalid WS number 0 / −1 / 1.5 / NaN" |
| P2 | Medium | Support > Av: the error is raised but KPIs are still returned, with phantom minutes (Σ A.MAN 7 > Layout MP 6) | F7, F13, F21–F24 | The engine computes on invalid input instead of withholding results | **Resolved by the combined minute rule (§12):** allocations on a WS that breaks Assigned + Support ≤ Available no longer feed any dependent KPI | "RESOLVED P2: support > available blocks every dependent KPI" + `workstationMinuteRule.test.ts` |
| P3 | Medium | `sampleCount` 30.5 was accepted as history | F27 / Q3 | Only non-negative was checked, not whole numbers | Sample count must be an integer ≥ 0 | "REGRESSION P3: fractional sample counts are invalid" |
| P4 | Low | An empty member of an active merged group held idle minutes with no warning | F16 / F13 | No idle check at unit level | `IDLE_ASSIGN_CAPACITY` warning (severity raised from info to warning everywhere) | "P4: an empty member of an active merged group…" |
| P5 | Low | Reversing the OB row order changed the loss in the 14th digit | F1, F9, F21–F24 | Float sums depend on order | Ops and section refs are processed in stable sequence order, so results are bit-identical | "identical inputs… input order does not matter" |
| P6 | Info | `approxEqual` was unused (dead code) | validation | — | Removed | — |
| N1 | Low (naming) | The KPI field `standardPaceOutput` (standard-pace maximum from the layout) could be confused with **observed** IoT output | F22 | Naming | **Needs your decision** (§10) | — |

No approved formula or business rule was changed by any fix.

---

## 9. Remaining risks and limitations
1. **P2: resolved** (§12). The UI should still show every `severity: "error"` warning prominently, and must not offer an "AI Suggest" result that has any `minuteViolations`.
2. **Machine, precedence, inventory and training constraints** are not checked in Phase 1; that is Phase 2. Phase 1 calculates any layout it is given, even one with mismatched machine types.
3. **Assumptions (README):**
   - machine-skill efficiency is treated as SMV/CT;
   - multiple history records are combined as a weighted mean;
   - skill is looked up by the operation's machine type;
   - workstation minutes are shared by SMV ratio (the v3 behaviour).
4. **F19 divides by 60.** This is exact while member Av sums to 60; a different sum raises `MERGED_AV_NOT_60`.
5. **Floating point.** Raw values carry up to about 4 ULP of noise. Display must round, and the engine must never be asked for exact equality.
6. **The oracle and the engine have the same author.** The oracle is an independent re-implementation in exact arithmetic, and every expected value was also derived by hand. An external IE review of the three scenarios is still recommended.

---

## 10. Decisions needed from you
- **P2: decided** by the mandatory combined minute rule (2026-11-28, §12). Dependent KPIs are `null`; independent KPIs are kept.
- **N1:** rename the field `standardPaceOutput` to `standardPaceOutput` and label it "Max output (standard pace)", keeping your formula, so it can never be mistaken for IoT-observed output? Recommendation: **yes**.

## 11. Readiness assessment

| Gate | Result |
|---|---|
| All 29 formulas independently verified | ✅ 29/29 PASS |
| All 4 business rules pass | ✅ 4/4 PASS |
| No critical or high-severity calculation issue open | ✅ P1 (high) fixed and regression-tested |
| Combined minute rule (Assigned + Support ≤ Available) | ✅ enforced centrally, 42 regression tests (§12) |
| Open medium / low items | ⚠️ N1 only, a naming choice and not a calculation error |

**Recommendation:** the Phase 1 calculation engine is **reliable enough to be the foundation** of the Automatic Line Balancing System. P2 is resolved, so Phase 2's optimizer cannot score a layout with phantom minutes: any candidate with `minuteViolations` gets `null` outputs and must be rejected. Phase 2 has **not** been started and waits for your explicit approval.

---

## 12. Addendum (2026-11-28): Combined workstation minute rule

**Rule (mandatory):** Assigned Minutes + Support Minutes ≤ Available Minutes, with Available > 0. Assigned ≤ Available and Support ≤ Available are each checked as well. It applies to standalone and merged workstations, and it is enforced centrally in the engine, not only in the UI.

### 12.1 What nidle-react does today (`src/pages/pre-production/NewLineLayout.tsx`)

| Where | Behaviour | Problem |
|---|---|---|
| `saveSupModal` (line 1053) | Av = `Math.max(1, Av)`. Sup > Av is rejected with a toast, **only in Minutes mode**. | Silently raises Av 0 to 1. **PCS mode is not checked**, so pcs × SMV can exceed Av. |
| Support Setup dialog (1664–1684) | The Av field is capped at 60; Sup is capped at Av while you type. | Values are silently changed. |
| `onSetSupMin` (1280) | Sup is silently clamped to [0, Av − 1]. | Values are silently changed. |
| Assigned minutes (`WSCard.tsx:79`, save `useLineLayoutData.ts:405`) | Never entered by the user: always derived as Av − Sup. Saved as Av − supMin even in PCS mode. | Assigned + Support is never checked. Stored `assignedMinutes` can disagree. |

**Reused:** the business intent (Support ≤ Available, Available > 0, merged groups share 60 minutes) and the default derived rule, Assigned = Av − Support.

**Not reused:** silent clamping. The engine reports problems and never changes a value.

### 12.2 Design

| Item | Implementation |
|---|---|
| Central check | `checkWorkstationMinutes(available, assigned, support)` in `lineBalancingValidation.ts` returns `{valid, reasons[], totalMinutes, excessMinutes, idleMinutes}`. It uses an EPSILON comparison, so 40.4 + 19.6 is not a false excess. |
| Assigned minutes | Default: derived as Av − Support, as in v3, so **no approved formula changes**. New optional `Workstation.assignMin` holds an explicit value, such as a saved layout's `assignedMinutes`. It is used exactly as given and reported with `assignedMinutesSource`. |
| Merged groups | Every member must pass. A failing member invalidates the whole group (`unit.minuteValid = false`), because the members share one operator's hour. If each member's total is within its Av, the group's total is within the group's Av. |
| Structured errors | `metrics.minuteViolations[]` lists `{wsNo, wsId, unitId, availableMinutes, assignedMinutes, supportMinutes, totalMinutes, excessMinutes, reasons[]}`, with the values exactly as entered. Each reason is also a `severity: "error"` warning carrying `wsNo` and `excessMinutes`: `INVALID_AVAILABLE_MINUTES`, `INVALID_ASSIGNED_MINUTES`, `ASSIGNED_EXCEEDS_AVAILABLE`, `SUPPORT_EXCEEDS_AVAILABLE`, `WORKSTATION_MINUTES_EXCEED_AVAILABLE`. |
| Dependent KPIs blocked | Any op with an allocation on a failing unit gets `allocationValid = false` and an `INVALID_ALLOCATION` warning; its rate, workload, A.MAN, gap and predicted values are `null`. The following are therefore `null`: bottleneck, actual, loss, balance efficiency, planned output, line efficiencies, predicted output, Σ A.MAN, and the loads of the affected WS and units. A valid WS that shares a blocked op also shows **no** load rather than an understated one. |
| Independent KPIs kept | Style SMV, CL, UCL/LCL, takt, minimum MP, R.MAN, Σ R.MAN, Layout MP, distinct operators, potential output (positions × standard work content), and every op or WS not touching an invalid allocation. |
| Empty WS | An empty WS with Av 0 is reported, but it blocks nothing because it has no allocations. |
| Revalidation | The engine is pure, so every call re-checks the current Av, Assigned and Support values. |

### 12.3 Verification

| Item | Result |
|---|---|
| Required table | 60/40/20 ✓ · 60/40/25 ✗ (+5) · 60/65/0 ✗ (+5) · 60/0/65 ✗ (+5) · 60/45/15 ✓ · 60/0/60 ✓ · 0/0/0 ✗ (no Av). Tested twice: as a pure check and through the full engine with structured errors. |
| Also tested | Decimal minutes (40.4 + 19.6 valid; 40.5 + 19.6 invalid by 0.1; Av 45.5); merged groups (valid 24 + 36; one member over by 4 → whole group blocked); PCS (40 pcs valid; 500 pcs → 75 min, over by 15; explicit 55 + 6 over by 1); Av changes (60 → 50 invalid by 10, → 70 valid with 10 idle; derived: Av 10 with support 15 over by 5); multi-op sections (explicit 50 → 20/30 with 10 idle; 70 → both ops blocked); empty and support-only WS; dependent blocked / independent kept; input not mutated; explicit value = derived value gives bit-identical KPIs. |
| 29 formulas | Unchanged: 56/56 checks, 0 oracle mismatches, largest error still 8.05 × 10⁻¹⁶ |
| Q1–Q4 | Unchanged; all business-rule tests pass |
| Tests | **317 total · 317 passed · 0 failed · 0 skipped** (50 suites). New file `workstationMinuteRule.test.ts`: 42 tests. |
| Coverage | **100 % lines · 95.28 % branches · 99.10 % functions** |
| Type-check | `tsc --noEmit` strict: 0 errors |

**Behaviour changes, both intended:**
- A WS with Av 0 that has operations now reports `INVALID_ALLOCATION` on its ops instead of `ZERO_ALLOCATION`.
- Σ A.MAN is now `null` (it was 7) when support exceeds Av.

Both tests were updated to the new behaviour.
