# AI Suggest vs published real layout boards

Date 2026-12-15. The NIDLE app could not be used (no sign-in), so two **published** sewing-line layouts were used instead. Both are teaching / lab examples from Bangladeshi textile sources, not audited factory records.

| Garment | Source | Operations | SMV (min) | People | Machines |
|---|---|---|---|---|---|
| Basic T-shirt | [Textiles Scholars: Operation Bulletin of a Basic T-shirt](https://textilesscholars.blogspot.com/2019/08/operation-bulletin-of-basic-t-shirt.html) | 16 | 5.08 | 22 (18 operators + 4 helpers) | 18 (7 OL, 6 SNL, 5 FL) |
| Polo shirt | [Textile Study Center: Line Balancing for Polo Shirt](https://textilestudycenter.com/study-on-line-balancing-for-polo-shirt/) (BUTEX lab report) | 28 | 12.70 (printed total 12.95) | 44 | 17 SNLS, 11 OVL, 6 FL, 1 BH, 1 BTN (from the board) |

## Method (same inputs for both)

- Operations, times, machine types and machine stock exactly as the published board.
- Precedence: operation order as published; feeder parts (back, neck rib, sleeve, collar, placket) inferred by me.
- Operators: no skill matrix is published, so every machine operator is 100 % on every machine type; helpers cannot run machines (the published operator / helper split). Standard pace, NPT 0.
- The published board is scored by the same engine (`evaluateLayout`). AI Suggest runs with the default rules (proximity gap 1) and the headcount fixed at the board's (± 0 %).
- Script: `scratchpad/real/realCompare.ts` (kept outside the product).

## Results (standard pace)

| | People | Slowest station (min) | Output (pcs/hr) | Balance | Operators < 70 % loaded |
|---|---|---|---|---|---|
| **T-shirt, published board** | 22 | 0.340 (Final Thread Cut, 1 helper) | 176.5 | 67.9 % | 13 |
| T-shirt, AI Maximum Output | 22 | 0.300 (Neck Rib Joining, Sleeve Hem, Arm Hole Top Stitch) | **200.0 (+13.3 %)** | 77.0 % | 8 |
| T-shirt, AI Minimum Manpower for ≥ 176 pcs/hr | **18** | 0.320 | 187.5 | 88.2 % | 2 |
| **Polo, published board** | 44 | 0.400 (Placket Box, Neck Top Stitch) | 150.0 | 72.2 % | 16 |
| Polo, AI Maximum Output (allowance 5 %) | **42** | 0.400 | 150.0 | 75.6 % | 11 |
| Polo, AI Minimum Manpower for ≥ 150 pcs/hr | **38** | 0.400 | 150.0 | 83.6 % | 2 |
| Polo, hand IE fix (same 44 people, 17 SNLS) | 44 | 0.390 | 153.8 | 74.0 % | — |
| **Polo, AI Maximum Output after the tie-break fix** | **42** | 0.380 | **157.8** | 79.5 % | 12 |
| Polo, AI Minimum Manpower for ≥ 150 pcs/hr, after the fix | **38** | 0.395 | 151.8 | 84.5 % | 2 |

## Findings

1. **T-shirt: better than the published board, and at the line's limit.** Same 22 people: 200 vs 176.5 pcs/hr. 200 is the most this line can make: all 5 flatlock machines are in use and three flatlock operations (0.25–0.30 min) cannot be split further or supported without breaking the flow order.
2. **Polo: same output with fewer people, but not the best output.** AI matches 150 pcs/hr with 42 people (Minimum Manpower: 38), but a hand fix reaches 153.8 with 44 people: move one lockstitch operator from Side Slit Tape Attach (3 operators at 0.21 min) to Neck Top Stitch, and let Placket Close support Placket Box. AI Suggest missed it and wrongly reported "more operators add no output".
3. **Cause of the miss:** two operations tie at the bottleneck (0.40). Relieving only one does not change output, so the search accepts no single move (a plateau). A tie-break on the number of bottleneck operations, or a move that relieves all tied operations together, would fix it.

## Fix (same day)

The score now counts the operations tied at the bottleneck: with equal output (and equal people), fewer tied operations wins, so relieving one of two tied operations is accepted as progress. Result on the same polo input: **157.8 pcs/hr with 42 people** (board 150 with 44; hand fix 153.8 with 44). The T-shirt result is unchanged (200 with 22). The 75-run simulated benchmark is unchanged (ties are rare when operators differ in speed). Regression test: `tests/aiSuggestImprovement/publishedBoards.test.ts`.

With the headcount forced to exactly 44 (allowance 0 %), Maximum Output still reports that the line can use only 43 people: it never adds operators who add no output, and its search found no use for more. That message is the search's finding, not a proof.

## Verdict

Before the fix AI Suggest was **not perfect** on these boards (it left about 2.5 % polo output on the table). After the fix it beats both published boards: T-shirt +13 % output with the same people (this line's flatlock limit), polo +5 % output with 2 fewer people. It is still a heuristic, not proven optimal, and the data are published examples with assumed skills: these results compare the method with an IE's board, not with real factory performance.
