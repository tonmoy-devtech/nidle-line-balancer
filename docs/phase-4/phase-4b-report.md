# Phase 4b report: layout document, storage, versions, backup, edits

> **Status: implemented, awaiting review.** Phase 4c has not been started.
> Reference: [phase-4b-scope.md](phase-4b-scope.md) (approved, D1–D10; D9 as clarified in its §11.1).

## 1. Results

| Check | Result |
|---|---|
| `npm test` | **609 / 609 pass**: 514 existing + 95 new Phase 4b tests |
| `npm run typecheck` (`tsc -b`, strict) | Clean |
| `npm run build` | Succeeds. Vite warns that the main chunk is 590 kB (180 kB gzip), because the Engine check page now bundles the optimizer and dataset for the self-test. Code-splitting is left for 4c, where the optimizer moves into a Web Worker anyway. |
| Browser (real localStorage) | Storage self-test 7 / 7 pass, including a real `QuotaExceededError`. Data & backup export, import preview, commit, re-import and tampered file checked. Light and dark themes, 375 px width, no console errors. |

## 2. What was built

| Area | Files |
|---|---|
| Document types | `src/types/pre-production/lineBalancingUi.types.ts` |
| Schema v1 (zod `^3.25`, strict) | `src/schemas/line-balancing/layoutDocument.schema.ts` |
| Storage | `src/services/line-balancing/storage/`: `keyValueStore.ts`, `layoutRepository.ts`, `localLayoutRepository.ts`, `migrations.ts`, `backup.ts`, `canonicalJson.ts`, `sha256.ts`, `storageSelfTest.ts` |
| Service (Promise API) | `src/services/line-balancing/layoutDocument.service.ts` |
| Engine glue | `src/utils/line-balancing/`: `evaluationContext.ts`, `layoutReadiness.ts`, `layoutDocumentFactory.ts`, `ENGINE_VERSION` in `lineBalancingConstants.ts` |
| Edits and undo | `src/utils/line-balancing/layoutEdits.ts`, `layoutDocumentReducer.ts`; hooks `src/hooks/useLayoutDocument.ts`, `useLiveEvaluation.ts` |
| UI (D5) | `src/components/line-balancing/DataBackupPanel.tsx` (on Rules & settings), `StorageSelfTestPanel.tsx` (on Engine check) |
| Tests | `src/services/line-balancing/tests/phase4b/` (5 files), `src/utils/line-balancing/tests/phase4b/` (3 files + fixtures) |

No engine formula, business rule, constraint or optimizer behaviour was changed. `ENGINE_VERSION = "1.0.0"` is a new constant only.

## 3. How the mandatory conditions are met

1. **Complete state, no silent change.**
   - `layout` is stored exactly.
   - Validation returns the input object, not zod's rebuilt copy, so key order and bytes are kept.
   - `NaN`, `±Infinity`, `-0` and `undefined` are refused with their path. JSON cannot store them faithfully, so they are not converted.
   - A round trip of 15 AI Suggest documents plus an all-features document gives deep-equal documents and deep-equal engine evaluations.
2. **Reproducibility.**
   - Every version stores its rules and a master-data snapshot (inventory, helper machine types, operators and training).
   - Approval stores a KPI snapshot and `ENGINE_VERSION`. `compareWithApproved` reports any later difference.
   - A test checks that restoring an approved version reproduces its approval KPIs exactly.
3. **Approved immutability.**
   - The repository refuses to replace or delete an approved record.
   - A test compares the approved record's raw bytes after every service operation.
   - Archive is stored as a separate marker, so archiving does not touch the record.
4. **Migrations and preservation.**
   - Migrations are an explicit registry. Each step works on a copy, and the result is validated.
   - Records are never rewritten on read, and approved records are never rewritten at all.
   - A migrated draft's original text goes to a pre-migration backup key before its first save.
   - Unreadable and unsupported records are listed, kept, never deleted, and exported as raw text.
5. **Identity and concurrency.**
   - Version ids are 128 random bits from `crypto.getRandomValues`, retried on collision.
   - Each draft has a revision counter, and saves are compare-and-set (`CONFLICT`).
   - There is at most one open draft per lineage (`DRAFT_EXISTS`).
6. **Import conflicts.**
   - The same id with different content is imported as a copy: a new lineage, a draft, origin `import`, and approval details written to the change log.
   - Import only adds keys, all or nothing, with rollback.
7. **Quota, checksum, recovery, self-test.**
   - Every write is atomic, with rollback, and a quota error leaves storage byte-identical.
   - Backups carry a SHA-256 checksum.
   - The index, archive list and storage marker can be rebuilt or are kept as backups.
   - The real-browser self-test runs from the Engine check page. Nothing deletes approved versions.
8. **Undo/redo.**
   - Undo history holds the complete editable content: layout, Manual SMV reviews and change log.
   - The live evaluation is derived from it, so every undo and redo recalculates and revalidates.
9. **zod `^3.25.76`**, the same range nidle-react uses.

**D9, as approved:**
- Edits keep the typed value and return a `manualSmvMembership` effect.
- The reducer records a pending review and writes raised / updated / cleared / confirmed / replaced / dropped entries to the change log.
- `suggestBlockers` blocks AI Suggest and `approvalBlockers` blocks approval, and the service refuses approval with `UNRESOLVED_REVIEWS`.
- The user resolves a review by confirming the value or entering a replacement.

## 4. Implementation decisions to review

| # | Decision | Why |
|---|---|---|
| I1 | **Index cache is tied to the schema version.** An older app no longer trusts an index written by a newer one. | Found by test C4: an old app was listing a newer-schema record as readable. |
| I2 | **Record and index are one atomic write**, rolled back if either fails. This is stronger than the scope's "the record is found on the next read". | Storage stays byte-identical on failure. If the rollback itself fails, the next read still rebuilds the index and finds the record (tested). |
| I3 | **An op entering a section that has an M-SMV takes the section's value** (Q1: one value per section). The section is then flagged for confirmation. | Giving the new op `0` would make the refs disagree, and the engine would silently ignore M for the whole section. |
| I4 | **Emptied section:** when a section with an M-SMV loses its last operation, or its workstation is removed, there is nothing left to carry the value. The value is recorded in the change log (`manualSmvDropped`) and any pending review is closed. | It can't be kept on refs that no longer exist. The log keeps the typed value. |
| I5 | **Returning a section to its confirmed operations** clears the review automatically, and logs it (`manualSmvReviewCleared`). | The value is valid again for exactly the membership it was set for. |
| I6 | **An inconsistent section** (refs already disagree, so the engine already ignores M) raises no review. A new op gets `0`, with a note. | There is no single typed value to confirm. The engine's `INCONSISTENT_MANUAL_SMV` warning stays. |
| I7 | **An imported copy of an approved version is a draft.** The approval (who, when) is written to its change log. | The approval belongs to the original identity. The file keeps the original bytes. |
| I8 | **Merging does not change available minutes.** The effect states the members' total (one operator has 60). | No silent value changes. The engine raises `MERGED_AV_NOT_60`. |
| I9 | **The self-test fills storage until the browser refuses.** | The desktop app's browser accepts about 52 M characters, against roughly 5 M in desktop Chrome, so a fixed oversized record did not trigger a quota error. Found in the real-browser run. |
| I10 | **An empty storage with no index is the normal state**, not a damaged index. | Found in the browser check (a false "index missing" notice). |

## 5. Known limits

- **Storage size.** localStorage holds roughly 80–100 versions (45–60 KB each) in a typical 5 MB browser. The panel shows usage against an assumed 5 M characters, and the self-test measures the real limit. The NIDLE API removes this limit later.
- **Checksum.** It detects accidental damage, not deliberate tampering (it uses no secret).
- **Hooks.** `useLayoutDocument` and `useLiveEvaluation` are thin wrappers. Their logic is unit-tested through the reducer and `evaluateDocument`. They get used in a real screen in 4c/4d.
- **Edit UI.** There is no UI for editing rules per layout yet. Each document stores its own rules, and the board (4d) can expose them.
