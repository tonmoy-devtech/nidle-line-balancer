# Phase 4f report: review & approval, saved layouts, dashboard

> **Status: implemented and verified; awaiting your review.** Nothing committed or pushed.
> Plan row 4f: feasibility gate, approval, versions, saved-layout table, dashboard tiles. Acceptance: approval is impossible while infeasible; versions never overwrite each other.

## 1. Starting state (verified)

`feature` at `47e52e4` = `origin/feature`, clean tree; `development` at `f9a072f`. Phase 4a–4e code was present. The three 4f screens were still placeholders.

## 2. What was built

| Feature | Implementation |
|---|---|
| **A. Review & approve** (`/layouts/:id/review`) | Inside the shared editor route, so the board, AI Suggest, Analytics and Review link to each other. Shows: the approval checklist; the engine KPI strip (planned MP, predicted output, standard bottleneck, takt, minimum MP, line and balance efficiency, bottleneck operations, …); layout details (ids, style, line, version, revision, status, origin, schema, target, dates, change history); a workstation table (machine, operator, operations, Av, minute rule, load, status); the existing constraint panel (errors / warnings / info). |
| A.2 Validation | The checklist uses `approvalBlockers`, the same function `service.approve` enforces. **Blocking:** unconfirmed Manual SMV (D9) and not feasible (engine errors, including minute violations and invalid merges). **Must be saved first:** the service approves the stored draft at its revision. **Warnings (not blocking):** settings the wizard rules would reject (shown, never corrected; no new rule invented). |
| A.3 Approval | Typed approver name (required) and optional note → confirmation dialog → `service.approve` (re-checks everything; one atomic write: status, approval record with time and engine version, revision + 1, "approved" log entry) → the editor reloads the approved version, now read-only, showing the approval record and the live-vs-approved comparison. "Create a draft to edit" uses the existing `createDraftFrom`. |
| A.4 Safety | Approve is disabled while busy and gone once approved. A duplicate or stale approval is refused by the service (IMMUTABLE / CONFLICT). A failed approval writes nothing (tested byte-for-byte). Approval is not available on phones. |
| **B. Saved layouts** (`/layouts`) | Every stored version from the existing repository, with the engine's KPIs: layout, style / line, version (+ latest), status (icon + text, "Not feasible"), planned MP, predicted output, target, updated, approved by, actions. Search (name, style, line, ids), status and style filters, show archived, sortable headers (`aria-sort`), 20 per page. Filters are kept in the URL (dashboard links). |
| B. Actions | **Edit** (drafts) / **View** (approved, read-only board), **Review**, **Versions** (version history of one layout), **Restore as draft** (approved versions in history, existing `createDraftFrom`; the one-draft rule's refusal is shown with "Open that draft"). |
| B.4 States | Loading; no layouts (start a layout); no matches (clear filters); storage failure (Try again); unreadable / unsupported records listed and kept, with a link to Data & backup; index repair message. |
| **C. Dashboard** (`/`) | Tiles: Layouts (lineages, with total versions), Drafts, Approved, Archived, Last updated, each linking to the filtered table. Recent layouts (5) with status, approver, predicted output, feasibility and Review. Unreadable-record notice. Empty state. Data reloads on every visit and when another tab writes storage. **No "pending review" tile:** the data model has no such state. |

## 3. Files

**New:**
- `src/utils/line-balancing/savedLayouts.ts`: rows (repository + `evaluateDocument`), filter / URL round-trip, sort, paging, dashboard stats, review checklist;
- `src/hooks/useLayoutListing.ts`;
- `src/utils/line-balancing/tests/phase4f/savedLayouts.test.ts` (12 tests);
- this report.

**Modified:**
- `src/pages/line-balancing/{Dashboard,SavedLayouts,LayoutReview}.tsx` (placeholders replaced);
- `src/router.tsx` (review route under `/layouts/:id`);
- `components/line-balancing/board/BoardHeader.tsx` (Review link);
- `utils/app/navigation.ts` (descriptions).

## 4. Architecture decisions

- **No new storage, schema or migration.** Everything goes through the document service and repository; the approval record is the existing 4b `ApprovalRecord`.
- **Every KPI is an engine value.** Rows evaluate the stored document with `evaluateDocument`; nothing is recalculated or stored twice.
- **One approval gate.** The UI shows the service's own blockers; the service re-checks on approve. React holds no business rules.
- **Version history** is a filter of the existing listing; restore uses the existing service, rules and messages.
- **Saved-layouts filter** is component state mirrored to the URL. This fixes a race found in the browser, where quick successive changes started from stale URL parameters.

## 5. Tests

| Check | Result |
|---|---|
| `npm test` | **744 / 744 pass** (12 new): listing = repository + engine values; corrupt record reported; storage failure returned, not thrown; empty dashboard all zero; search / status / style / history / archived filters; URL round-trip; sort both directions with empty values last; paging; dashboard counts = records and update after save and approval; checklist (saved, unsaved, approved); D9 blocks in checklist and service with nothing written; infeasible blocks with nothing written; approval stores approver, note and time; duplicate / stale / blank-name approvals refused; approved cannot be saved or edited; a new draft never touches the approved bytes |
| `npm run typecheck` | Clean |
| `npm run build` | Succeeds, **no warnings**. Dashboard 4.9 kB, SavedLayouts 10.3 kB, LayoutReview 10.5 kB |
| Regression | All Phase 1–4e suites unchanged and passing (engine, constraints, optimizer, wizard, AI Suggest, board, undo / redo, storage and versions, analytics) |

## 6. Browser verification (dev server, representative data)

Data: four layouts created through the app's own wizard code (Jacket Max Output, T-Shirt Min Manpower, Polo Best Fit, Hoodie manual).

| Scenario | Result |
|---|---|
| Empty dashboard | "No layouts yet" + New layout |
| Dashboard | 4 layouts / 4 drafts / 0 approved; predicted outputs equal the engine (Jacket 109.1, T-Shirt 133.2). After approval, save and a new draft: 4 layouts, 5 versions, 4 drafts, 1 approved; the most recently saved layout is listed first. Drafts tile → table filtered to drafts |
| Review: unsaved change | Rename → "Unsaved changes … save first", Approve disabled; saved on the board → passes |
| Approval | Name + note → dialog (focus on Cancel; Escape returns focus to the button) → Approve: stored approver, note, ISO time, revision 3, "approved" log; page shows the approved record, "re-evaluation matches exactly" |
| Infeasible | Polo with WS1 Av 0: "not feasible" blocking item with the engine's reason, constraint panel, Approve disabled |
| Approved read-only | Board has no undo / save / add / drag; bytes unchanged through review, board, history, new draft |
| Version history | Versions → v2 draft (latest) + v1 approved; Restore while a draft exists → existing refusal + "Open that draft", nothing written |
| Search / filter / sort | "polo" → 1 row; clear + Drafts → 3 rows (race fixed); Planned MP asc 12/18/20, desc 20/18/12; sidebar link resets the filter |
| Accessibility | Scans of the dashboard, table, review (draft and approved) and dialog: 0 unnamed controls, 0 duplicate ids (one fixed: a duplicated `constraint-panel` id), no broken ARIA references; one h1 per page; table headers present; status shown by icon + text |
| Responsive / themes | 375 / 768 / 1024 px, dark and light: no horizontal page overflow (the table scrolls inside its card on phones); approval hidden on phones |
| Console / network | No console errors; only local dev-server requests (all 200 / 304) |

Test data removed afterwards (storage back to the theme key only).

## 7. Confirmations

- Phase 1–4e behaviour intact: no engine, formula, constraint, optimizer, schema or storage change; all earlier tests pass.
- No Phase 5 work; no NIDLE API, IoT, LLM or paid service.
- `nidleweb-react` not modified (its working tree is clean).
- Git: branch `feature`, HEAD `47e52e4`; all Phase 4f changes (including §9) **uncommitted and unpushed**.

## 8. Known limitations

- No "pending review" state (not in the data model), so there's no such tile.
- Approver identity is a typed name, not authentication (approved 4b model).
- The table loads and evaluates every stored version (≈ 0.4 ms each); fine for browser storage, but it would need paging at the source for very large data.
- On phones the table scrolls horizontally inside its card.

## 9. Added at review

| Change | Detail |
|---|---|
| **Planned MP required (wizard step 3)** | Label marked "*", field `required` / `aria-required`. Trying to continue to Start without it keeps the wizard on Resources, shows a warning alert ("Planned MP is required…") and focuses the field; the alert clears once a value is typed. Invalid values still show the existing validation message. New helper `plannedMpMissing` + test. Browser-verified |
| **Master data page (`/data`)** | Was still the planned-screen placeholder labelled "4c": the 4c scope covered only the wizard, which uses this data internally. Now a read-only page using the same `loadMasterData()`: styles (with engine style SMV) and each style's operation breakdown, operators (attendance, machine skills, trained operations, search, present-only), machine types and each line's machine inventory. No edits, no new storage. The unused `PlannedScreen` placeholder component was removed. Browser-verified (values equal the dataset, 375 px no overflow, no console errors) |

Totals after these: **745 / 745 tests**, type-check clean, build without warnings.
