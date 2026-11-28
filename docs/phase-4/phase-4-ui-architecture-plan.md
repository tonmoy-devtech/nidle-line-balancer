# Phase 4: UI and workflow architecture plan

> **Status: proposal for review.** No Phase 4 UI code has been written. Implementation starts only after this plan, and the decisions in §10, are approved.

**Goal:** turn the verified engine into a complete line-balancing application that an IE engineer can use end to end:
- choose a style and resources;
- ask for **AI Suggest** (the three optimised alternatives);
- understand **why** each alternative looks the way it does;
- adjust it by hand with live, trustworthy KPIs;
- try what-if changes;
- approve and save.

The approach is to design the workflow around one editable layout document that the engine judges continuously, not to build screens around the engine.

---

## 1. What exists today (inspection)

### 1.1 The application
| Item | State |
|---|---|
| App | `main.tsx` → `App.tsx` → one development status page (`pages/EngineStatus.tsx`, 100 lines) |
| Stack | React 19, Vite 6, TypeScript strict, Tailwind 4 (`data-theme` dark mode), PrimeReact 10, lucide-react |
| Not present yet | router, app shell (sidebar/header), state management, charts, persistence, forms |

### 1.2 Engine interfaces the UI will use
| Call | What the UI uses it for | Measured time |
|---|---|---|
| `evaluateLayout(layout, context)` | Live KPIs, warnings, minute violations, constraint errors and the `feasible` flag after **every edit** | **0.25–0.40 ms** → run synchronously on every change |
| `generateAlternatives(input)` → 3 × `LayoutAlternative` | AI Suggest: layouts, assignments, explanations, optimality notes, skill fit, utilisation | **75–545 ms** → must run in a **Web Worker** so the UI never freezes |
| `compareAlternatives(alts)` | The comparison table (approved vs provisional KPIs are flagged) | < 1 ms |
| `runWhatIf(input, baseline, changes)` | Re-optimise, or re-evaluate manual edits, with KPI deltas and explanation lines | same as one objective → **worker** |
| `optimizerInputForStyle`, `DEFAULT_PROVISIONAL_RULES`, `checkWorkstationMinutes`, `buildPrecedenceGraph` | Wizard set-up, rules screen, inline minute validation, the OB precedence view | < 1 ms |

**Contract rule:** the UI never calculates a KPI itself. It formats and rounds engine values for display only.

### 1.3 Simulated data
`LINE_BALANCING_DATASET` provides 5 styles, 11 machine types, 12 lines with inventory, 60 operators (attendance, training, skills), and 1,063 IoT history records. It carries `isSimulated: true`, which **must be visible on every screen** as a persistent "Simulated data" badge.

### 1.4 The NIDLE v3 New Line Layout workflow (the reference)
**Flow today:**
1. Gantt → create a layout item (line, buyer, style, quantities).
2. Open the board, then "Copy or Import": from the breakdown (default or blank WS) or from another layout.
3. Set Eff % / MP / Allow % in the top bar.
4. Type WS numbers into the OB table (ASN WS / Sup WS), or use the "+ assign" dialogs on WS cards.
5. Use the support setup, group/ungroup, merge WS, operator search, IoT device, M-SMV, technical details and control charts as needed.
6. Save. After the first save, copy/import is locked.

**Features to keep:** all of the above, with the same terms (WS, ASN / Sup WS, Av / Asgn / Sup minutes, M-SMV, R.MAN / A.MAN, merged WS, groups, CL / UCL / LCL).

**v3 problems this design fixes** (all confirmed in the Stage 1 audit):

| v3 problem | Phase 4 answer |
|---|---|
| KPIs are only calculated at save time, some wrongly (split ops, A.MAN, merged loads) | Every KPI is live from the audited engine after every edit |
| Values are silently clamped (Av, Sup) and PCS-mode support isn't checked | Values are never clamped. Problems appear as inline errors (minute rule), and the layout is marked not feasible. |
| No drag-and-drop; WS numbers are typed and silently renumbered | Drag operations between WS. Typing WS numbers stays available, but renumbering always asks first. |
| Copy/import is locked after the first save | AI Suggest and import create a **new version**; the earlier version stays intact |
| Support mode isn't saved | It's part of the saved layout document |
| No explanation of why the line looks as it does | An explanation panel and "Why?" on every WS and operator |

### 1.5 NIDLE conventions reused (patterns, not imports from nidle-react)
- **Layout:** `RootLayout` = Sidebar + Header + `<Outlet/>` inside `PrimeReactProvider`; the sidebar auto-collapses at ≤ 1024 px.
- **Look:** primary `#7367f0`, dark background `#111826`, Public Sans, `data-theme` dark variant.
- **Components:** PrimeReact (DataTable, Dialog, Dropdown, Steps, Tag, Toast, Sidebar for drawers), lucide icons, ApexCharts for charts.
- **Folders:** `pages/<domain>`, `components/<feature>`, `services/<domain>/*.service.ts` (Promise API), `types/<domain>/*.types.ts`, `utils/<domain>`, `hooks/`.
- **Feedback:** a toast on save, success and failure; confirmation before anything destructive.

---

## 2. Principles
1. **One document, one judge.** The working layout (`LayoutInput` plus metadata) is the only state that can be edited. Every view reads `evaluateLayout(document)`.
2. **AI Suggest and manual editing are one workflow.** A suggestion opens on the same board, so editing it is normal manual work.
3. **Honesty in the UI:**
   - "Simulated data" badge;
   - "Provisional" badges on unconfirmed rules and KPIs;
   - "Heuristic", "Proven minimum" or "Gap n" labels;
   - "Not feasible" banners that list the reasons;
   - "Unquantified" marking on explanations.
4. **Nothing is lost.** Undo/redo, versions, and confirmation before destructive actions.
5. **Fast:**
   - board edits finish under 16 ms (the engine takes 0.4 ms);
   - the optimizer runs in a worker with a visible spinner and a cancel button.

---

## 3. User journey

```
Dashboard ──► New layout wizard ───────────────────────────────► Layout board ──► Review & approve ──► Saved layouts
              1 Style & line                                     (manual edits,     (feasibility gate,      (versions,
              2 OB & precedence check                             live KPIs,          sign-off)               reopen,
              3 Resources (MP, target, Eff, NPT,                  violations,                                 compare)
                attendance, machines)                             Why?, what-if)
              4 Start: ┬─ AI Suggest ─► Alternatives & comparison ─► pick one ─┘
                       └─ Manual (blank, or one op per WS) ────────────────────┘
```

**Secondary flows:**
- open a saved layout, edit it as a new version, re-approve;
- run what-if from the board, compare before and after, and apply it or discard it;
- view analytics (workload, control charts, skill heat-map) for any version.

---

## 4. Screens (the 13 required screens, plus settings)

| # | Required screen | Route | Form | Key content |
|---|---|---|---|---|
| 1 | Dashboard | `/` | page | Recent layouts and their status, KPI tiles of approved layouts, data badge, "New layout" |
| 2 | Create Layout Wizard | `/layouts/new` | 4-step page (PrimeReact Steps) | Steps in §3; nothing is saved until step 4 |
| 3 | OB & Operation Management | wizard step 2 + board tab "Operations" | page section | OB grid (seq, op, part, M/C, SMV, TR, Dep), precedence graph view, inferred-vs-explicit badges, cycle/Dep errors |
| 4 | Manpower & Resources | wizard step 3 + board "Settings" drawer | page section | Planned MP, target, Eff %, tolerance %, NPT %; attendance list; machine inventory |
| 5 | Automatic Balancing Results | `/layouts/:id/suggest` | page | Progress (worker), the 3 alternative cards, infeasible reasons |
| 6 | Three-Alternative Comparison | same page, tab "Compare" | table | `compareAlternatives` rows, better value highlighted, provisional KPIs flagged, optimality notes |
| 7 | Workstation Layout Board | `/layouts/:id/board` | page | KPI strip, OB table, WS grid (cards), constraint panel, control chart; drag-and-drop |
| 8 | Workstation Details | board drawer (right) | drawer | M/C, Av/Asgn/Sup minutes with live minute-rule check, M-SMV, groups, support, IoT device, tech details, "Why this WS?" |
| 9 | Operator Assignment | board drawer tab | drawer | Ranked candidates (eligible / rejected with the reason), predicted CT, skill margin, history source |
| 10 | What-if Analysis | board drawer "What-if" | drawer | Change list (absent, machines, target, MP, NPT, move op, assign operator), before/after deltas, explanation, apply or discard |
| 11 | KPI & Workload Analytics | `/layouts/:id/analytics` | page | Operation control chart (workload vs CL/UCL/LCL), WS load chart, merged-group loads, utilisation, skill heat-map |
| 12 | Final Review & Approval | `/layouts/:id/review` | page | Feasibility checklist (must be all green), KPI summary, open warnings, provisional items listed, approver sign-off |
| 13 | Saved Layouts | `/layouts` | page | Table (style, line, version, status, operators, predicted output, feasible), open / duplicate / compare / archive |
| + | Rules & Settings | `/settings` | page | The provisional rules (§2 of docs/phase-3) with "Provisional" labels; reset to defaults |
| + | Master data (read-only) | `/data` | page | Styles / OB, operators, machines, lines; simulated badge |

**Board sketch (desktop, ≥ 1280 px):**
```
┌ Header: Style STY-POLO-01 · Line 01 · v3 (draft) · [Simulated] · Undo Redo · AI Suggest · What-if · Review ┐
├ KPI strip: MP 18 · Std output 133.3 · Predicted 132.6 · Bal.eff 70.4% · Line eff 70.0% · ⚠ 2 warnings · ✔ Feasible ┤
├──────────── OB table (ops, ASN WS, Sup WS, R.MAN, A.MAN, workload bar) ────────────┬── Constraint panel ──┤
├──────────── WS grid: [WS1 SNLS | Rahima 1.05 | 0.30 min ▓▓▓░] [WS2 …] … drag ops ───┤   Explanations / Why  │
└──────────── Control chart (ApexCharts): workload per op vs CL / UCL / LCL ─────────┴──────────────────────┘
```

---

## 5. Component architecture (nidle folder conventions)

```
src/
  layouts/RootLayout.tsx                 Sidebar + Header + Outlet + data badge + toasts
  router.tsx                             all routes (as in nidle)
  pages/line-balancing/
    Dashboard.tsx  LayoutWizard.tsx  SuggestResults.tsx  LayoutBoard.tsx
    LayoutAnalytics.tsx  LayoutReview.tsx  SavedLayouts.tsx  RulesSettings.tsx  MasterData.tsx
  components/common/                     PageHeader, KpiTile, StatusBadge, SimulatedBadge, ProvisionalBadge,
                                         EmptyState, ConfirmDialog, Panel (nidle pattern)
  components/line-balancing/
    wizard/      StyleLineStep, OperationsStep, ResourcesStep, StartStep
    operations/  OperationsTable, PrecedenceView
    suggest/     AlternativeCard, ComparisonTable, OptimalityNote, OptimizerProgress
    board/       KpiStrip, OBTable, WSGrid, WSCard, MergedGroupCard, ConstraintPanel, DragLayer
    drawers/     WorkstationDrawer, OperatorPicker, SupportDialog, GroupDialog, WhatIfDrawer, SettingsDrawer
    explain/     ExplanationList, WhyPopover
    charts/      OperationControlChart, WorkstationLoadChart, SkillHeatmap
  contexts/LayoutDocumentContext.tsx     document + dispatch + derived evaluation
  hooks/
    useLayoutDocument.ts   (reducer, undo/redo)
    useLiveEvaluation.ts   (memoised evaluateLayout)
    useOptimizerWorker.ts  (run / cancel / progress)
    useMode.ts             (dark mode, nidle pattern)
  utils/line-balancing/
    layoutEdits.ts         PURE edit operations on LayoutInput (unit-tested)
    kpiFormat.ts           single place for labels, units, rounding, provisional flags
  services/line-balancing/
    masterData.service.ts  Promise API over the simulated dataset
    layoutDocument.service.ts  versioned save/load (localStorage now; NIDLE API later)
  workers/optimizer.worker.ts            generateAlternatives / runWhatIf off the main thread
  types/pre-production/lineBalancingUi.types.ts   LayoutDocument, Version, Approval
```

---

## 6. State and data flow
- **`LayoutDocument`:**
  - id, name, styleId, lineId;
  - status (`draft` | `approved` | `archived`);
  - version number and parent version;
  - `layout: LayoutInput` (settings and supportMode included);
  - `rules: ProvisionalRules`;
  - `origin` (`manual` | `maxOutput` | `minManpower` | `bestSkillFit` | `whatIf`);
  - approval `{ by, at, note }`;
  - `updatedAt`.
- **Editing:** `LayoutDocumentContext` holds the document plus a `useReducer` of **pure** edits from `layoutEdits.ts`:
  - assign, move, split, unassign;
  - set operator, Av, Sup / PCS, M-SMV;
  - group, merge, add or delete WS;
  - set device;
  - settings.

  Each edit returns a new `LayoutInput`. It's undoable, with a 50-step history.
- **Derived state:**
  - `evaluation = useMemo(() => evaluateLayout(layout, constraintContext), [layout])`;
  - the KPI strip, warnings, the constraint panel and the charts all read it;
  - `feasible` gates the Review step.
- **Optimizer:**
  - `useOptimizerWorker` posts `{ kind: 'alternatives' | 'whatIf', input }` to a native Vite worker (`new Worker(new URL(...), { type: 'module' })`, no extra library);
  - it shows progress and can cancel by terminating the worker;
  - results are plain JSON.
- **Persistence:**
  - services return Promises, just like the nidle services;
  - for now they store versioned JSON in `localStorage` under the key `nlb.layouts.v1`;
  - loaded data is validated before use, and a corrupt entry is skipped with a toast, never crashing the app.

---

## 7. Integration plan
| Layer | Now (Phase 4) | Later (NIDLE integration) |
|---|---|---|
| Master data | Simulated dataset through `masterData.service` | Swap the service to axios calls on NIDLE endpoints (styles/OB, employees, machine types, skill matrix, operation analysis). The UI doesn't change. |
| Layouts | `localStorage` with versions | Adapter to the v3 save payload (`lineLayoutInfo` + `operationWorkstationConfig` + `wsMergeConfig`). The input types already mirror v3. |
| Observed output | Not shown (only standard-pace / planned / predicted) | IoT production compared with predicted, in analytics |
| Engine | Imported directly; optimizer in a worker | Unchanged |

---

## 8. Proposed dependencies (each needs your approval)
| Package | Why | Used in nidle-react? |
|---|---|---|
| `react-router-dom` ^7.6 | Routes, deep links to layouts | yes |
| `apexcharts` ^5 + `react-apexcharts` ^1.7 | Control chart, load chart, heat-map | yes |
| `zod` ^3.25 | Validate saved documents on load | yes |
| *(none for drag-and-drop)* | Native HTML5 drag-and-drop with keyboard alternatives; `react-dnd` is optional (§10) | — |
| *(none for toasts)* | PrimeReact `Toast` (already installed) instead of adding react-toastify | — |

---

## 9. Implementation sub-phases (each ends with tests, a browser walkthrough and your review)
| Sub-phase | Delivers | Acceptance |
|---|---|---|
| **4a Shell** | Router, RootLayout (sidebar / header / theme toggle / data badge), empty pages, Rules & Settings page | All routes load; dark/light; no console errors |
| **4b Document model** | `LayoutDocument` types, pure `layoutEdits.ts`, reducer + undo/redo, `layoutDocument.service`, live evaluation hook | Unit tests for every edit (input unchanged, engine-valid output), the save/load round-trip, and corrupt-data handling |
| **4c Wizard + AI Suggest** | 4-step wizard, worker, alternative cards, comparison, explanations, "Open on board" | All 5 styles produce 3 alternatives in the browser without freezing the UI; infeasible reasons shown |
| **4d Board** | KPI strip, OB table, WS cards, drag-and-drop, drawers (WS details, operator picker, support, group, merge), constraint panel, v3 feature parity | Every v3 feature in §1.4 works. Live KPIs equal `evaluateLayout`. The minute rule shows inline. |
| **4e What-if + analytics** | What-if drawer (apply/discard), charts, skill heat-map | Deltas equal the engine; charts use workload, not SMV |
| **4f Review, saved layouts, dashboard** | Feasibility gate, approval, versions, saved-layout table, dashboard tiles | Approval is impossible while infeasible; versions never overwrite each other |

**Testing approach:**
- pure logic (edits, formatting, services, worker protocol) with `node:test`, as today;
- screens verified in the browser at each sub-phase, with screenshots;
- `npm test`, `npm run build` and `npm run typecheck` stay green throughout.

---

## 10. Decisions needed before implementation
1. **Approval:** this app has no login. Should approval be a typed approver name plus a note, with a timestamp (recommended), or something else?
2. **Dependencies:** approve `react-router-dom`, `apexcharts` + `react-apexcharts` and `zod`, all already used by nidle-react?
3. **Drag-and-drop:** native HTML5 (recommended, no dependency), or `react-dnd` as in nidle-react?
4. **Persistence:** browser `localStorage` for now (recommended), or a small mock API server?
5. **Editing approved layouts:** read-only, where editing creates a new draft version (recommended)?
6. **Screen sizes:** desktop-first (≥ 1280 px), with tablet support and the board read-only on phones (recommended)?
7. **UI tests:** pure-logic tests plus browser verification (recommended, no new test dependency), or add React Testing Library?
