# Phase 4b: Layout document, storage, versions and live evaluation (scope for review)

> **Status: approved (D1–D10 as recommended, D9 with the clarification in §11.1). Implemented; see [phase-4b-report.md](phase-4b-report.md).** This document stays the implementation reference.
>
> Reference: [phase-4-ui-architecture-plan.md](phase-4-ui-architecture-plan.md) (approved). Where this scope refines or deviates from the plan, it says so in §10.

---

## 1. Goal

Give every later screen (wizard, AI Suggest, board, analytics, review) one **layout document**. It must:

1. Hold the **exact** layout state, so that saving and loading never changes a value or a KPI.
2. Be saved and loaded through a **storage abstraction** (localStorage now, the NIDLE API later), with **schema versions and explicit migrations**.
3. Support **versions**: drafts are edited; approved versions are immutable; editing an approved version creates a new draft.
4. Be **backed up and restored** as a checksummed JSON file.
5. Be **evaluated live** by the audited engine (`evaluateLayout`), never by formulas in React.
6. Be **edited** only through pure, tested edit functions, with undo/redo (this is in the approved plan's 4b row; see decision D1).

Out of scope for 4b: the wizard, the board, drag-and-drop, the optimizer worker, charts, the review/approval screen and the saved-layouts table (4c–4f). 4b delivers the model, services, hooks and tests those screens will use.

---

## 2. The layout document (schema v1)

Types in `src/types/pre-production/lineBalancingUi.types.ts` (the file name the plan gives).

```ts
interface LayoutDocument {               // one stored VERSION of one layout
  schemaVersion: 1;
  layoutId: string;                      // lineage id, the same across versions
  versionId: string;                     // unique per version
  versionNo: number;                     // 1, 2, 3 … within the lineage
  parentVersionId: string | null;        // the version this one was created from
  status: "draft" | "approved";          // "archived" is a lifecycle marker, see §4.4
  revision: number;                      // draft save counter (optimistic concurrency)
  name: string;
  styleId: string;
  styleLabel: string;                    // style no / item at creation, for display without master data
  lineId: string;
  dataSource: "simulated";               // carried into export; real NIDLE data later
  origin: {
    kind: "manual" | "maxOutput" | "minManpower" | "bestSkillFit" | "whatIf" | "restore" | "import" | "copy";
    sourceVersionId: string | null;
  };
  layout: LayoutInput;                   // EXACTLY the engine input (below)
  rules: ProvisionalRules;               // the provisional rules in force for this version
  context: EvaluationContextSnapshot;    // master data needed to re-evaluate (below)
  approval: ApprovalRecord | null;
  createdAt: string;                     // ISO 8601, injected clock
  updatedAt: string;
}

interface EvaluationContextSnapshot {    // plain JSON; no Map / Set
  machineInventory: Record<string, number> | null;
  helperMachineTypes: string[];
  operators: { id: string; name: string; present: boolean; trainedOperations: string[] }[];
}

interface ApprovalRecord {
  by: string;                            // typed approver name (decision 1, Phase 4 plan)
  note: string;
  at: string;                            // ISO 8601
  engineVersion: string;                 // ENGINE_VERSION constant at approval
  kpiSnapshot: ApprovedKpiSnapshot;      // see §7.1 (decision D7)
}
```

### 2.1 What "exact layout state" covers

`layout: LayoutInput` is stored whole, field for field, with no transformation. That includes everything the user asked to be preserved:

| Requirement | Where it lives |
|---|---|
| Operation assignments | `workstations[].assignOps[]` (`OpRef`: `seq`, `manualSmv`, `groupId`, `supportPcs`, `supportMin`, `part`) |
| Workstation IDs and numbers | `workstations[].id`, `.no` (never renumbered on save or load) |
| Machine / operator / device | `workstations[].mcType`, `.operator`, `.deviceId` |
| Support minutes and pieces | `workstations[].supMin`, `.supportOps[]`, `.supportPcsTotal`, ref `supportMin` / `supportPcs`, `settings.supportMode` |
| Explicit assigned minutes | `workstations[].assignMin` (absent vs `null` vs number all preserved) |
| Available minutes | `workstations[].avMin` |
| Merged groups | `mergeConfigs[]` (`id`, `wsIds`) |
| Operation groups | `workstations[].groups.assign[]` / `.support[]` (`gid`, `seqs`, `groupName`, `part`) |
| Manual SMV | ref `manualSmv` (0 = no override, Q1) |
| Settings | `settings` (planned MP, tolerance, Eff, target, NPT, support mode) |
| OB as used | `ob[]` (seq, operation, mcType, smv, dep, training flag, part, ids) |
| Performance inputs | `performance` (history and machine skills for this style) |
| Operator pool | `availableOperatorIds` |
| Approval / version metadata | `status`, `versionNo`, `parentVersionId`, `revision`, `approval`, timestamps |

**Fidelity rules:**

- A document that loads is **deep-equal** (`assert.deepStrictEqual`) to the document that was saved, and its `evaluateLayout` result is deep-equal to the result before saving.
- **Absent and `null` are different** and both are kept (`assignMin`, `part`, `mergeConfigs`, `targetOutputPerHour`). The factory and the edits never create keys whose value is `undefined`, because JSON would drop them and break deep-equality. A test enforces this.
- **Non-finite numbers** (`NaN`, `±Infinity`) cannot be stored in JSON (`NaN` becomes `null`; `1e999` parses as `Infinity`). Saving a document that contains one is **refused** with the field path. It is never converted. Loading a record that contains one (for example `1e999`) marks it unreadable.
- No rounding, trimming, sorting, renumbering or defaulting happens on save or load.

### 2.2 Validation

- Runtime schema with **zod** (approved dependency; added now). I propose `zod@^3.25`, the same range nidle-react uses.
- The zod schema mirrors the TypeScript types. A compile-time check proves `z.infer<schema>` and `LayoutDocument` are assignable both ways, so they cannot drift apart.
- **Structure only.** The schema checks shapes and types: required fields, strings, finite numbers, enums, integer `schemaVersion`/`versionNo`/`revision`. It does **not** check business ranges (Av > 60, support > Av, NPT ≥ 100, …). Those are the engine's job and show up as warnings and violations. A layout that the engine finds infeasible can still be saved as a draft; it simply cannot be approved.
- **Unknown fields are rejected and reported** (`.strict()`), never silently dropped (decision D4).
- **Missing required fields are reported**, never filled with defaults.
- Validation errors carry paths, for example `layout.workstations[3].assignOps[0].supportMin: expected number, received string`.

---

## 3. Storage

### 3.1 Abstraction

```
KeyValueStore        getItem / setItem / removeItem / keys()        ← localStorage or in-memory
  └─ LayoutRepository (interface)                                    ← what services depend on
       └─ LocalLayoutRepository (localStorage implementation)        ← later: ApiLayoutRepository (NIDLE)
            └─ layoutDocument.service.ts                              ← Promise API used by the UI
```

- `KeyValueStore` extends the `KeyValueStorage` interface already used for the theme (4a).
- `createMemoryStore()` is used by tests; it can be told to fail (quota, unavailable, the n-th write fails) to test failure paths.
- `LayoutRepository` returns typed results (`{ ok: true, value } | { ok: false, error }`), never throws on bad data. Error codes: `STORAGE_UNAVAILABLE`, `QUOTA_EXCEEDED`, `NOT_FOUND`, `CONFLICT`, `IMMUTABLE`, `DRAFT_EXISTS`, `INVALID_DOCUMENT`, `NOT_FEASIBLE`, `UNSUPPORTED_SCHEMA`, `IMPORT_REJECTED`.
- The service injects `clock()` and `newId()` so tests are deterministic. In the browser, ids use `crypto.getRandomValues` (`crypto.randomUUID` and `crypto.subtle` are missing when the app is opened over plain HTTP on a LAN IP, which is how NIDLE demos are served).

### 3.2 Keys

| Key | Holds | Notes |
|---|---|---|
| `nlb.store.meta` | `{ storeFormat: 1 }` | Lets a future storage layout migrate as a whole |
| `nlb.layout.<versionId>` | One `LayoutDocument` as JSON | The source of truth. One key per version. |
| `nlb.layouts.index` | `{ indexFormat: 1, entries: [summary…] }` | A **cache** for fast listing; rebuilt from the `nlb.layout.*` keys whenever it is missing, unparseable or inconsistent |
| `nlb.layouts.lifecycle` | `{ archived: versionId[] }` | Archive markers, kept outside the immutable records (§4.4) |
| `nlb.backup.premigration.<versionId>` | Raw string of a record before it was rewritten in a newer schema | Only when a migrated draft is saved (§5) |

**Write order and failure safety:**

1. Validate and serialize the document first. Nothing is written if that fails.
2. Write the version record (one `setItem`, atomic in the browser).
3. Update the index. If that fails, the record is still there and the next read rebuilds the index; the error is reported.
4. A quota error in step 2 leaves storage **byte-identical** to before. Tests compare every key before and after.

**Size.** Measured on the simulated data: one version is 29–44 KB of `layout` (about 80 % of that is the style's performance history) plus about 15 KB of context. Roughly 45–60 KB per version, so about 80–100 versions fit in a typical 5 MB localStorage. The "Data & backup" section (decision D5) shows usage and warns above 80 %. Sharing one stored snapshot across versions would cut this a lot, but it couples versions together; I propose keeping each version self-contained for now (decision D8).

---

## 4. Versions and saving

### 4.1 Lifecycle

```
create ──► draft v1 ──save──► draft v1 (revision+1) ──approve──► approved v1 (frozen)
                                                                    │
                                     edit approved ─────────────────┘──► draft v2 (parent = v1)
restore any earlier version ──► new draft vN+1 (parent = restored version, origin "restore")
```

- **At most one open draft per layout lineage.** Editing an approved version, or restoring an old one, while a draft exists returns `DRAFT_EXISTS` with that draft's id, so the UI can offer to open it. Nothing is overwritten.
- **Approved versions are immutable.** Saving onto one returns `IMMUTABLE`. Its stored bytes never change (tests compare the raw string before and after every operation).
- **Approve** (`approve(versionId, { by, note })`) re-evaluates the document with the engine itself (it does not trust a flag from the caller) and refuses with `NOT_FEASIBLE` while `feasible` is false. This is the plan's 4f rule; the service enforces it in 4b so it can be tested, and the 4f screen adds the UI.
- Drafts can be deleted. Approved versions cannot be deleted in Phase 4.

### 4.2 Saving a draft (decision D3)

A draft is saved **in place**, and `revision` goes up by 1. Versions are created only by approval-then-edit, restore, AI Suggest, import or "save as copy", as the plan says.

`save(doc, { expectedRevision })`:

| Situation | Result |
|---|---|
| Content identical to the stored revision | `unchanged`: nothing is written, `revision` and `updatedAt` stay as they are (**duplicate saves are idempotent**) |
| Stored revision equals `expectedRevision`, content differs | Saved, `revision + 1` |
| Stored revision is newer (another tab saved) | `CONFLICT` with both revisions; nothing written. The user can reload or "save as copy". |
| The version is approved | `IMMUTABLE` |
| The document fails validation | `INVALID_DOCUMENT` with paths; nothing written |

"Identical content" compares a canonical JSON (keys sorted) of everything except `revision` and `updatedAt`.

### 4.3 Restore

`restore(versionId)` creates a new draft whose `layout`, `rules` and `context` are deep-equal to the restored version, with `parentVersionId` = the restored version, `origin.kind = "restore"` and `approval = null`. The restored version is not touched. This is how an approved layout is brought back for editing.

### 4.4 Archive

The plan lists `archived` as a status. Changing a field inside an approved record would break immutability, so archiving is stored as a marker in `nlb.layouts.lifecycle`, and the document's `status` stays `draft` or `approved`. The saved-layouts table (4f) shows "archived" from that marker. Unarchiving removes the marker. (See §10.)

---

## 5. Schema versions and migrations

- Every record carries `schemaVersion`. The app's current version is `CURRENT_SCHEMA_VERSION = 1`.
- **Migrations are an explicit registry**, one step per version: `{ from: 1, to: 2, migrate(raw) }`. Loading a v1 record when the app is at v3 runs v1→v2→v3 in order, and validates the result against the v3 schema.
- A migration never guesses. If a value cannot be carried over unambiguously, the migration fails with a reason; it does not drop or reinterpret data.
- **Migration happens in memory on read.** The stored record is not rewritten when it is read.
  - **Approved** records are never rewritten. They are migrated in memory every time they are read, so their stored bytes stay exactly as approved.
  - When a migrated **draft** is saved, the original raw string is first copied to `nlb.backup.premigration.<versionId>`, then the record is written in the current schema.
- **Outcomes when reading a record:**

| Record | Result |
|---|---|
| `schemaVersion` = current, valid | Loaded |
| Older version, migrations succeed and the result is valid | Loaded, flagged "migrated from vN" |
| Older version, a migration fails or the result is invalid | **Unreadable** (reason names the step). Raw data kept. |
| `schemaVersion` **newer** than the app | **Unsupported** ("created by a newer version"). Listed read-only. Never migrated, rewritten or deleted. |
| `schemaVersion` missing or not a positive integer | Unreadable |
| Not JSON | Unreadable |

- Unreadable and unsupported records stay in storage, appear in the storage-health list (decision D5) and are included in backups as raw text. The app never deletes them on its own.
- There are no real migrations yet, because v1 is the first schema. The mechanics are tested with a **synthetic test registry** (v1→v2→v3 with a renamed field, an added field and a deliberately failing step), injected into the repository.

---

## 6. Backup, export and import

### 6.1 File format

```json
{
  "format": "nidle-line-balancer.backup",
  "formatVersion": 1,
  "exportedAt": "2026-11-28T10:00:00.000Z",
  "dataSource": "simulated",
  "records": [ /* each stored LayoutDocument, exactly as stored (its own schemaVersion) */ ],
  "lifecycle": { "archived": [] },
  "unreadable": [ { "key": "nlb.layout.…", "raw": "…", "reason": "…" } ],
  "checksum": { "algorithm": "SHA-256", "value": "…" }
}
```

- The checksum is SHA-256 over the canonical JSON of the file without the `checksum` field. It detects accidental damage (truncation, editing), not deliberate tampering.
- `crypto.subtle` is not available over plain HTTP on a LAN address, so SHA-256 is a small in-project implementation, tested against the standard NIST test vectors. No dependency.
- Records are exported **as stored**, so an approved record keeps its original bytes; import runs the same migrations as a normal read.
- Export can cover everything or selected lineages (the 4f table uses the latter).

### 6.2 Import

1. Parse, check `format`, `formatVersion` and the checksum. Any failure rejects the whole file with a reason.
2. Validate (and migrate in memory) every record. Produce a **preview**: new / identical (skipped) / id conflict (imported as a copy) / invalid / unsupported.
3. Commit is **all or nothing**. Import only adds keys; it never overwrites an existing record, and **never touches an approved one**. If a write fails part-way, the keys already written are removed and the index restored.

| Incoming record | Action |
|---|---|
| `versionId` not in storage | Added as is |
| Same `versionId`, identical content | Skipped ("already present"), so importing the same file twice changes nothing |
| Same `versionId`, different content | Imported as a **copy** (new `layoutId` / `versionId`, `origin.kind = "import"`, source id recorded); the existing one is untouched (decision D6) |
| Invalid or unsupported | Not imported; listed in the preview with the reason |
| `unreadable` entries in the file | Not imported (shown in the preview only) |

---

## 7. Live evaluation

- `evaluationContextFor(doc): ConstraintContext` builds the engine's constraint context from the stored snapshot: inventory, helper types, trained operations (only when `rules.enforceTraining`), machine skills from `layout.performance`, limits from `rules`, assembly part names from `rules`.
  - **Equivalence test:** for every suggested layout, `evaluationContextFor(doc)` gives the same evaluation as the Phase 3 `constraintContextFor(optimizerInput, rules)`. There is one context builder per source, and the test proves they agree.
- `useLiveEvaluation(doc)` = `useMemo(() => evaluateLayout(doc.layout, context), [doc.layout, context])`, with the context memoized on `doc.rules` and `doc.context`. Measured cost: 0.25–0.40 ms per evaluation, so it runs on every edit without a worker.
- **No formula code in React.** Components read KPIs from the evaluation. A test scans `src/components`, `src/pages`, `src/hooks` and `src/layouts` for engine arithmetic patterns (`/ 60`, `* 60`, `MINUTES_PER_HOUR` use outside the engine and `kpiFormat`) and fails if it finds them.

### 7.1 Approved KPI snapshot (decision D7)

At approval, the service stores a small KPI snapshot (`feasible`, layout MP, operators, bottleneck, standard-pace, planned and predicted output, balance and line efficiency, violation and constraint-error counts) and `ENGINE_VERSION`. When an approved version is opened, the live evaluation is compared with that snapshot. If anything differs (for example, after an engine fix), the screen shows **"Re-evaluation differs from the approved result"** with both values. The app never silently presents new numbers as the approved ones.

---

## 8. Edits, reducer and undo/redo (decision D1)

### 8.1 Pure edit functions (`src/utils/line-balancing/layoutEdits.ts`)

Each edit is `(layout, args) → EditResult`:

```ts
type EditResult =
  | { ok: true; layout: LayoutInput; effects: EditEffect[] }   // effects: every derived change, in words
  | { ok: false; reason: string; code: EditErrorCode };
```

**Contract for every edit (tested for every edit):**
- The input `layout` is never mutated (deep-frozen in tests).
- It never throws.
- Numbers are stored exactly as given. No clamping or rounding. Out-of-range values are accepted, and the engine reports them (minute rule, warnings). Only non-finite numbers are refused.
- A structurally impossible request (unknown WS, op not on that WS, seq not in OB, merging a WS with itself) returns `ok: false` with a reason.
- **No silent cascades.** When an edit must change something else to keep references valid (an op leaving a WS also leaves its group; removing a WS removes it from a merge; renumbering updates `mergeConfigs.wsIds`), the change is listed in `effects` and is part of the same undo step.
- The result passes the document schema, and `evaluateLayout` runs on it without throwing.

**Edits** (the plan's list):

| Group | Edits |
|---|---|
| Assignment | `assignOperation` (adding the same op to a second WS is a split), `unassignOperation`, `moveOperation` |
| Support | `addSupport`, `removeSupport`, `setSupportMinutes`, `setSupportPieces`, `setWorkstationSupportMinutes` |
| Workstation values | `setAvailableMinutes`, `setAssignedMinutes` (set or clear `assignMin`), `setManualSmv` (section M-SMV, written to every ref in the section, as Q1 defines), `setOperator`, `setMachineType`, `setDevice` |
| Structure | `addWorkstation` (next free number; others are not renumbered), `removeWorkstation`, `renumberWorkstations` (explicit order only) |
| Merge and groups | `mergeWorkstations`, `unmergeWorkstations`, `groupOperations`, `ungroupOperations` |
| Settings | `updateSettings` (includes support mode; switching mode keeps both minutes and pieces values and only changes which one the engine reads, listed as an effect) |

### 8.2 Reducer and undo/redo

- `layoutDocumentReducer(state, action)` is a pure function holding `past / present / future`, capped at **50 steps**.
- A successful edit pushes one step; a failed edit changes nothing and sets `lastError`.
- `dirty` = the present differs (canonical compare) from the last saved revision. Saving does not clear the undo history.
- Undo history lives in memory only (not persisted).
- `useLayoutDocument` is a thin `useReducer` wrapper; the reducer itself is unit-tested (no React test library, decision 7 of the plan).

---

## 9. Files

| File | Content |
|---|---|
| `src/types/pre-production/lineBalancingUi.types.ts` | `LayoutDocument`, `EvaluationContextSnapshot`, `ApprovalRecord`, `ApprovedKpiSnapshot`, repository result and error types, `EditResult` |
| `src/schemas/line-balancing/layoutDocument.schema.ts` | zod schema v1 (+ the type-equivalence check) |
| `src/services/line-balancing/storage/keyValueStore.ts` | `KeyValueStore`, localStorage adapter, memory store with failure injection |
| `src/services/line-balancing/storage/layoutRepository.ts` | `LayoutRepository` interface |
| `src/services/line-balancing/storage/localLayoutRepository.ts` | localStorage implementation: keys, index rebuild, health report |
| `src/services/line-balancing/storage/migrations.ts` | Registry, `CURRENT_SCHEMA_VERSION`, `readRecord` (parse → version → migrate → validate) |
| `src/services/line-balancing/storage/backup.ts` | Export, import preview, all-or-nothing commit |
| `src/services/line-balancing/storage/sha256.ts`, `canonicalJson.ts` | Checksum and canonical JSON |
| `src/services/line-balancing/layoutDocument.service.ts` | Promise API: create, list, get, save, saveAsCopy, approve, editApproved, restore, archive, deleteDraft, export, import, health |
| `src/utils/line-balancing/layoutDocumentFactory.ts` | Documents from a suggested alternative, from a style (empty), from a restore |
| `src/utils/line-balancing/evaluationContext.ts` | `snapshotContext`, `evaluationContextFor`, `approvedKpiSnapshot`, `compareWithApproved` |
| `src/utils/line-balancing/layoutEdits.ts` | Pure edits |
| `src/utils/line-balancing/layoutDocumentReducer.ts` | Reducer, undo/redo |
| `src/hooks/useLayoutDocument.ts`, `src/hooks/useLiveEvaluation.ts` | Thin React wrappers |
| `src/utils/line-balancing/lineBalancingConstants.ts` | + `ENGINE_VERSION` (no formula change) |
| `src/pages/line-balancing/RulesSettings.tsx` + `src/components/line-balancing/DataBackupPanel.tsx` | Only if D5 is approved |
| `src/pages/EngineStatus.tsx` | + a storage self-test (D5) |
| Tests under `src/**/tests/phase4b/` | §12 |
| `docs/phase-4/phase-4b-report.md`, `README.md` | Report and status update at the end |

No engine formula, business rule or Phase 3 behaviour changes.

---

## 10. Refinements to the approved plan (reported, not silent)

| Plan says | This scope | Why |
|---|---|---|
| One localStorage key `nlb.layouts.v1` | One key per version + a rebuildable index | One corrupt byte would otherwise lose every layout, every save would rewrite megabytes, and a quota error would block all saves |
| Status `draft` \| `approved` \| `archived` | `draft` \| `approved` in the record, archive as a separate marker | Keeps approved records byte-immutable |
| Origin `manual` \| 3 objectives \| `whatIf` | + `restore`, `import`, `copy` | Records where a version came from |
| Document: id, name, style, line, status, version, layout, rules, origin, approval, updatedAt | + `revision`, `context` snapshot, `dataSource`, `styleLabel`, `createdAt`, approval `engineVersion` and `kpiSnapshot` | Concurrency, reproducible KPIs, honest data labelling |
| "A corrupt entry is skipped with a toast" | Skipped **and kept**, listed in storage health, included in backups | Never lose data |
| Approval gate in 4f | Enforced by the service in 4b, UI in 4f | So it can be tested with the rest of the versioning |

---

## 11. Decisions for you

| # | Question | Recommendation |
|---|---|---|
| **D1** | Your 4b list did not mention the pure edit functions and undo/redo, but the approved plan's 4b row includes them. Keep them in 4b? | **Keep** (as approved). Otherwise they move to 4d with the board. |
| **D2** | Store a master-data snapshot (inventory, helper types, operators and training) in each version? | **Yes.** Approved KPIs then stay reproducible when master data changes. "Refresh from master data" later creates a new draft. |
| **D3** | Draft save: overwrite in place with a revision counter, or a new version on every save? | **In place + revision.** Versions come from approval, restore, suggest, import and copies. |
| **D4** | Unknown fields in stored or imported data: reject and report, or strip? | **Reject and report.** Raw data is kept. |
| **D5** | Small UI in 4b: a "Data & backup" section on Rules & settings (storage use, unreadable / unsupported records, export, import with preview) and a storage self-test on Engine check (round trip of all 5 styles in real browser localStorage under a separate prefix, cleaned up afterwards)? | **Yes**, so 4b can be checked in the browser and not only in Node. |
| **D6** | Import conflict (same id, different content): import as a copy, or skip? | **Import as a copy.** Never overwrite; never touch approved records. |
| **D7** | Store a KPI snapshot at approval and flag any later difference? | **Yes.** |
| **D8** | Each version self-contained (≈45–60 KB, ~80–100 versions in 5 MB), or shared snapshots (smaller, but versions depend on each other)? | **Self-contained** for now. The NIDLE API removes the size limit later. |
| **D9** | **Missing definition (M-SMV).** Moving an op out of (or into) a section that has an M-SMV changes what the section total means. Example: ops 0.30 + 0.30 with M = 0.25; after one op leaves, M = 0.25 would apply to a single 0.30 op. The engine only warns when M exceeds the new total. What should the edit do? | **Keep the typed value** (no silent change) and return an effect **"M-SMV 0.25 on WS 5 now covers 1 op instead of 2, check it"** that the board shows until the user confirms or changes it. Alternatives: clear M (changes a user value), or block the move until M is cleared. |
| **D10** | zod version | **`^3.25`**, the range nidle-react uses |

### 11.1 D9 as approved

When an operation moves into or out of a section that carries a Manual SMV:

- the original typed value is kept;
- the section is marked as needing explicit confirmation (`LayoutDocument.manualSmvReviews`);
- the old value is not treated as confirmed for the new membership;
- the user confirms the retained value or enters a replacement;
- AI Suggest and approval are blocked while any confirmation is pending;
- raising, updating, confirming, replacing and dropping are written to the layout's change history (`LayoutDocument.changeLog`).

---

## 12. Acceptance criteria and tests

All tests use `node:test`. No new test library.

**A. Round-trip fidelity**
- A1. For each of the 5 styles × 3 alternatives, and for a hand-built document that uses **every** feature (split op, support in both modes, `supMin` and per-ref minutes, `assignMin` absent / `null` / number, merged group, op groups in both sections, M-SMV, device ids, unstaffed WS, a minute-rule violation, `targetOutputPerHour: null`, NPT > 0, training flags, parts): save → new repository over the same store → load. The document is `deepStrictEqual`, and so is `evaluateLayout`.
- A2. The same after an export → clear → import.
- A3. No `undefined`-valued keys in factory or edit output.
- A4. Saving a document with `NaN` / `Infinity` anywhere is refused with the path; storage is unchanged.
- A5. `evaluationContextFor(doc)` gives the same evaluation as `constraintContextFor(optimizerInput, rules)` for every suggested layout.

**B. Versions and saving**
- B1. Draft save increments `revision`; an identical save returns `unchanged` and writes nothing (store write count is 0).
- B2. Saving twice with the same `expectedRevision` and different content: the first succeeds, the second returns `CONFLICT`; the stored content is the first one.
- B3. Saving onto an approved version returns `IMMUTABLE`; its raw string is byte-identical before and after **every** service operation in the test suite.
- B4. Approve refuses an infeasible document (`NOT_FEASIBLE`) and accepts a feasible one; the approval record and KPI snapshot are stored.
- B5. Editing an approved version creates draft v+1 with the right parent; a second attempt returns `DRAFT_EXISTS`.
- B6. **Restoring an approved layout** creates a new draft whose `layout`, `rules` and `context` deep-equal the approved version, and whose evaluation equals the approved KPI snapshot; the approved record is unchanged.
- B7. Archive / unarchive do not change any version record.
- B8. Approved versions cannot be deleted; drafts can.
- B9. A changed engine result on an approved version is reported by `compareWithApproved` (simulated by altering the snapshot).

**C. Schema versions and migrations**
- C1. With a synthetic registry (v1→v2→v3), a v1 record loads as v3, is flagged "migrated", and deep-equals the expected v3 document.
- C2. A failing step makes the record unreadable with the step in the reason; its raw string is unchanged.
- C3. A migration whose output fails validation is unreadable, not loaded.
- C4. `schemaVersion` newer than the app: listed as unsupported, never rewritten or deleted, kept in the export.
- C5. Missing, zero, negative or fractional `schemaVersion`: unreadable.
- C6. An approved v1 record read by a v3 app is never rewritten.
- C7. Saving a migrated draft first writes the pre-migration backup key with the original raw string.

**D. Corrupted storage**
- D1. Invalid JSON in one record: that record is unreadable, all others load, nothing throws.
- D2. Wrong types (string for a number, object for an array): unreadable, with paths.
- D3. Missing required fields (for example no `workstations`, no `settings.supportMode`, an `OpRef` without `seq`): unreadable with paths; **never defaulted**.
- D4. Unknown fields, at the top level and nested: unreadable with paths.
- D5. `1e999` in a number field: unreadable.
- D6. Index missing, not JSON, wrong shape, pointing at a missing record, or missing a record: rebuilt from the records, and the problem is reported.
- D7. Storage unavailable (access throws): every call returns `STORAGE_UNAVAILABLE`; nothing throws.
- D8. Quota exceeded while saving: `QUOTA_EXCEEDED`; every key byte-identical to before.
- D9. The index write fails after the record write: the record is found on the next read.

**E. Backup**
- E1. Export → clear storage → import gives identical records (raw strings equal) and an identical lifecycle.
- E2. A changed byte in the file fails the checksum; a truncated file fails to parse; wrong `format` / `formatVersion` is rejected. Storage is unchanged in every case.
- E3. Importing the same file twice: the second import adds nothing.
- E4. Same id, different content: imported as a copy; the existing record (approved or draft) is unchanged.
- E5. A write failure part-way through an import rolls back every key written by that import.
- E6. SHA-256 matches the NIST test vectors (empty string, "abc", the 448-bit and 896-bit messages, one million "a").

**F. Live evaluation**
- F1. `useLiveEvaluation`'s pure core returns exactly `evaluateLayout(doc.layout, evaluationContextFor(doc))`.
- F2. The "no formulas in React" scan passes.

**G. Edits and undo**
- G1. For every edit: input not mutated (deep-frozen), no throw, output passes the schema, `evaluateLayout` runs, values stored exactly as given, a hand-checked expected result.
- G2. Every invalid request returns `ok: false` with a code.
- G3. Every cascade is listed in `effects` (op leaving a grouped section, WS removal in a merge, renumbering with merges, support mode switch, D9 M-SMV case).
- G4. Undo / redo restore exact earlier states; the 51st step drops the oldest; a new edit after undo clears the redo stack; a failed edit adds no step.

**H. Whole project**
- H1. All existing 514 tests still pass, plus the new ones.
- H2. `npm run typecheck` clean, `npm run build` succeeds.
- H3. Browser (if D5 is approved): the storage self-test passes in real localStorage; export downloads a file; importing it shows the preview and restores; a corrupt record put into localStorage by hand shows up as unreadable without breaking any page; light and dark; 1440 / 1024 / 375 widths; no console errors.
- H4. A report (`docs/phase-4/phase-4b-report.md`) and the README status updated. Then stop for review before 4c.

---

## 13. Implementation order (after approval)

1. Types, zod schema, canonical JSON, SHA-256 (+ tests A3, A4, E6).
2. Key-value store, migrations registry, repository, index rebuild (+ C, D).
3. Service: versions, save, approve, restore, archive (+ B).
4. Backup export / import (+ E, A2).
5. Evaluation context, KPI snapshot, live-evaluation core (+ A1, A5, F).
6. Edits, reducer, undo/redo, hooks (+ G).
7. D5 UI, browser check, report.
