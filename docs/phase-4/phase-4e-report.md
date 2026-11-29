# Phase 4e report: analytics and what-if (kept small)

> **Status: implemented and verified; awaiting your review.** Nothing committed.
> Plan row 4e: what-if drawer (apply / discard), charts, skill heat-map. Acceptance: deltas equal the engine; charts use workload, not SMV.

## What was built

One page, `/layouts/:id/analytics`. It sits inside the shared editor route, so unsaved board edits are included, and the board, AI Suggest and Analytics link to each other. It has four sections:

| Section | Content |
|---|---|
| What-if: settings | Planned MP, target, efficiency, tolerance and NPT are checked with the wizard rules. The engine evaluates a copy; a before / after / change table covers CL, UCL, LCL, takt, minimum MP, planned and predicted output and line efficiencies, plus feasibility. **Apply** = one undoable `updateSettings`; **Discard** resets. Apply is disabled on approved versions and phones |
| Operation workload | Bar per operation (engine workload F12, never SMV) with CL / UCL / LCL lines; status shown by colour and text |
| Operator load | Bar per operator unit (merged groups as one, F19) with the same lines |
| Skill heat-map | Operators of the layout × its machine types, using the stored machine-skill values. Machines in use are outlined; values below the minimum skill are flagged with "!" |

**Simplifications:**
- No chart library: plain bars, so no new dependency (page chunk 10.45 kB).
- The what-if covers settings only. Re-optimising with attendance or machine changes is what AI Suggest does already, so it isn't duplicated.

Files:
- new: `utils/line-balancing/analytics.ts`, `pages/line-balancing/LayoutAnalytics.tsx` (placeholder replaced), test `tests/phase4e/analytics.test.ts` (5);
- edited: `router.tsx` (route under `/layouts/:id`), `BoardHeader.tsx` (view links), `navigation.ts` (description).

No engine, optimizer or schema change.

## Checks

| Check | Result |
|---|---|
| Tests | 732 / 732 (5 new: chart values = engine values, what-if deltas = engine run on the edited copy, heat-map lookup) |
| Type-check / build | Clean / no warnings |
| Browser (Jacket, 22 WS) | All sections render. NPT 0 → 10 shows predicted output 109.1 → 98.2; Apply → board shows 98.2; Undo → 109.1, clean. Planned MP 2.5 is refused (`aria-invalid` + message), and Apply stays disabled. Discard resets. At 375 px there's no overflow and Apply is disabled. No console errors; test data removed |

## Remaining

- **Phase 4f** (kept small): review & approval screen, saved-layouts table, dashboard tiles.
- **Phase 5:** not authorized.
