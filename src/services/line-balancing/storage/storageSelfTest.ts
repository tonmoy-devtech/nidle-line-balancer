// ─── Storage self-test (Phase 4b, decision D5) ──────────────────────────────
// Exercises the real storage path end to end on any KeyValueStore: the Engine
// check page runs it on the browser's own localStorage (under a separate key
// prefix, cleaned up afterwards); the Node tests run it on the memory store.
// It never touches the app's own keys.

import { LINE_BALANCING_DATASET as D } from "../../../static-data/line-balancing/index.ts";
import { generateAlternatives } from "../../../utils/line-balancing/optimizer/objectives.ts";
import { optimizerInputForStyle } from "../../../utils/line-balancing/optimizer/optimizerInput.ts";
import { resolveRules } from "../../../utils/line-balancing/optimizer/provisionalRules.ts";
import { contextFor, documentFromAlternative } from "../../../utils/line-balancing/layoutDocumentFactory.ts";
import { evaluateDocument } from "../../../utils/line-balancing/evaluationContext.ts";
import type { LayoutEvaluation } from "../../../utils/line-balancing/layoutEvaluation.ts";
import { CURRENT_SCHEMA_VERSION, type LayoutDocument } from "../../../types/pre-production/lineBalancingUi.types.ts";
import { canonicalJson } from "./canonicalJson.ts";
import { isQuotaError, type KeyValueStore } from "./keyValueStore.ts";
import { LocalLayoutRepository } from "./localLayoutRepository.ts";
import { createLayoutDocumentCore, randomId } from "../layoutDocument.service.ts";

export const SELF_TEST_PREFIX = "nlb-selftest.";

export interface SelfTestStep {
  name: string;
  pass: boolean;
  detail: string;
}

/** Everything the engine reports, in comparable form (no Maps / Sets). */
export function evaluationFingerprint(e: LayoutEvaluation): string {
  return canonicalJson({
    feasible: e.feasible,
    kpis: e.metrics.kpis,
    operations: e.metrics.operations,
    workstations: e.metrics.workstations,
    units: e.metrics.units,
    minuteViolations: e.metrics.minuteViolations,
    warnings: e.metrics.warnings,
    constraintWarnings: e.constraints.warnings,
    constraintErrors: e.constraints.errorCount,
  });
}

/** Counts writes, so "nothing was written" can be checked on real storage too. */
function countingStore(store: KeyValueStore): KeyValueStore & { writes: number } {
  const wrapped = {
    writes: 0,
    getItem: (k: string) => store.getItem(k),
    setItem: (k: string, v: string) => { store.setItem(k, v); wrapped.writes++; },
    removeItem: (k: string) => { store.removeItem(k); wrapped.writes++; },
    keys: () => store.keys(),
  };
  return wrapped;
}

const ownKeys = (store: KeyValueStore, prefix: string) => store.keys().filter((k) => k.startsWith(prefix)).sort();
const snapshot = (store: KeyValueStore, prefix: string) => Object.fromEntries(ownKeys(store, prefix).map((k) => [k, store.getItem(k)]));
const clear = (store: KeyValueStore, prefix: string) => ownKeys(store, prefix).forEach((k) => store.removeItem(k));

export interface SelfTestOptions {
  prefix?: string;
  /** Stop filling storage after this many characters if the browser has not refused (default 160 M). */
  fillCapChars?: number;
  /** Lets a UI yield between steps. */
  onStep?: (step: SelfTestStep) => void | Promise<void>;
}

export async function runStorageSelfTest(rawStore: KeyValueStore, options: SelfTestOptions = {}): Promise<SelfTestStep[]> {
  const prefix = options.prefix ?? SELF_TEST_PREFIX;
  const store = countingStore(rawStore);
  const steps: SelfTestStep[] = [];
  const step = async (name: string, run: () => string) => {
    let result: SelfTestStep;
    try {
      result = { name, pass: true, detail: run() };
    } catch (error) {
      result = { name, pass: false, detail: error instanceof Error ? error.message : String(error) };
    }
    steps.push(result);
    await options.onStep?.(result);
  };
  const check = (cond: boolean, message: string) => {
    if (!cond) throw new Error(message);
  };
  const clock = () => new Date().toISOString();
  const core = () => createLayoutDocumentCore({ repo: new LocalLayoutRepository(store, { prefix }), clock, newId: randomId });

  try {
    clear(store, prefix);
  } catch (error) {
    const failed = { name: "Open browser storage", pass: false, detail: `Storage cannot be used: ${error instanceof Error ? error.message : String(error)}` };
    steps.push(failed);
    await options.onStep?.(failed);
    return steps;
  }
  const created: { doc: LayoutDocument; fingerprint: string }[] = [];

  await step("Round trip: 5 styles × 3 AI Suggest layouts", () => {
    const svc = core();
    for (const style of D.styles) {
      const settings = { plannedMP: style.ob.length, balanceTolerancePct: 10, targetEfficiencyPct: 85, targetOutputPerHour: 100, expectedNptPct: 5, supportMode: "minutes" as const };
      const input = optimizerInputForStyle(D, style.id, "L01", settings);
      const rules = resolveRules(input.rules);
      for (const alt of generateAlternatives(input)) {
        const doc = documentFromAlternative(alt, {
          layoutId: randomId(), versionId: randomId(), at: clock(), name: `${style.item} ${alt.label}`, style, lineId: "L01", rules, context: contextFor(input),
        });
        if (!doc) continue;
        const saved = svc.create(doc);
        check(saved.ok, `create failed: ${saved.ok ? "" : saved.error.message}`);
        created.push({ doc, fingerprint: evaluationFingerprint(evaluateDocument(doc)) });
      }
    }
    const fresh = core(); // a new repository instance reading the same storage
    for (const c of created) {
      const loaded = fresh.get(c.doc.versionId);
      check(loaded.ok, `reload failed for ${c.doc.name}`);
      if (!loaded.ok) continue;
      check(canonicalJson(loaded.value.doc) === canonicalJson(c.doc), `document differs after reload: ${c.doc.name}`);
      check(evaluationFingerprint(evaluateDocument(loaded.value.doc)) === c.fingerprint, `engine result differs after reload: ${c.doc.name}`);
    }
    check(created.length >= 10, `only ${created.length} layouts were created`);
    return `${created.length} layouts saved, reloaded and re-evaluated with identical documents and engine results.`;
  });

  await step("Duplicate save writes nothing; a stale revision is a conflict", () => {
    const svc = core();
    const target = created[0]?.doc;
    check(!!target, "no layout to test with");
    if (!target) return "";
    const before = store.writes;
    const again = svc.saveDraft(target, target.revision);
    check(again.ok && again.value.status === "unchanged", "identical save was not reported as unchanged");
    check(store.writes === before, `identical save wrote ${store.writes - before} key(s)`);
    const edited = { ...target, name: `${target.name} (edited)` };
    const first = svc.saveDraft(edited, target.revision);
    check(first.ok && first.value.status === "saved", "first save failed");
    const stale = svc.saveDraft({ ...target, name: `${target.name} (other tab)` }, target.revision);
    check(!stale.ok && stale.error.code === "CONFLICT", "stale save was not refused as a conflict");
    const stored = svc.get(target.versionId);
    check(stored.ok && stored.value.doc.name === edited.name, "the first save was overwritten");
    return "Identical save: 0 writes. Second tab's stale save: CONFLICT, first save kept.";
  });

  await step("Approved version is immutable; edit and restore create new drafts", () => {
    const svc = core();
    const feasible = created.find((c) => evaluateDocument(c.doc).feasible && c !== created[0]);
    check(!!feasible, "no feasible layout to approve");
    if (!feasible) return "";
    const approved = svc.approve(feasible.doc.versionId, feasible.doc.revision, { by: "Self-test", note: "storage check" });
    check(approved.ok, `approve failed: ${approved.ok ? "" : approved.error.message}`);
    const rawBefore = store.getItem(`${prefix}layout.${feasible.doc.versionId}`);
    const overwrite = svc.saveDraft({ ...feasible.doc, name: "changed" }, feasible.doc.revision);
    check(!overwrite.ok, "saving onto an approved version was accepted");
    const draft = svc.createDraftFrom(feasible.doc.versionId, "edit");
    check(draft.ok, `edit draft failed: ${draft.ok ? "" : draft.error.message}`);
    if (!draft.ok) return "";
    check(draft.value.versionNo === 2 && draft.value.parentVersionId === feasible.doc.versionId, "new draft has the wrong version links");
    check(canonicalJson(draft.value.layout) === canonicalJson(feasible.doc.layout), "the new draft's layout differs from the approved one");
    const second = svc.createDraftFrom(feasible.doc.versionId, "restore");
    check(!second.ok && second.error.code === "DRAFT_EXISTS", "a second open draft was allowed");
    const rawAfter = store.getItem(`${prefix}layout.${feasible.doc.versionId}`);
    check(rawBefore === rawAfter, "the approved record's bytes changed");
    return "Approved record bytes unchanged; edit created draft v2; a second draft was refused.";
  });

  await step("Corrupt and newer-schema records are reported and kept", () => {
    store.setItem(`${prefix}layout.corrupt-record`, "{ not json");
    store.setItem(`${prefix}layout.future-record`, JSON.stringify({ schemaVersion: 99, versionId: "future-record" }));
    const svc = core();
    const listed = svc.list();
    check(listed.ok, "listing failed");
    if (!listed.ok) return "";
    const states = Object.fromEntries(listed.value.problems.map((p) => [p.versionId, p.state]));
    check(states["corrupt-record"] === "unreadable", "the corrupt record was not reported as unreadable");
    check(states["future-record"] === "unsupported", "the newer-schema record was not reported as unsupported");
    check(listed.value.summaries.length === created.length + 1, "readable layouts were affected by the corrupt records");
    check(store.getItem(`${prefix}layout.corrupt-record`) === "{ not json", "the corrupt record was changed");
    return `${listed.value.summaries.length} readable versions listed; 1 unreadable and 1 unsupported record reported and left untouched.`;
  });

  await step("Backup: export → clear → import restores identical records", () => {
    const svc = core();
    const exported = svc.exportBackup();
    check(exported.ok, "export failed");
    if (!exported.ok) return "";
    const before = snapshot(store, `${prefix}layout.`);
    clear(store, prefix);
    const preview = core().previewImport(exported.value.text);
    check(preview.ok, `import preview failed: ${preview.ok ? "" : preview.error.message}`);
    if (!preview.ok) return "";
    const committed = core().commitImport(preview.value);
    check(committed.ok, `import failed: ${committed.ok ? "" : committed.error.message}`);
    const after = snapshot(store, `${prefix}layout.`);
    const readable = Object.keys(before).filter((k) => !k.endsWith("corrupt-record") && !k.endsWith("future-record"));
    for (const k of readable) check(before[k] === after[k], `record ${k} differs after import`);
    const tampered = exported.value.text.replace("Self-test", "Someone else");
    const rejected = core().previewImport(tampered);
    check(!rejected.ok && rejected.error.code === "IMPORT_REJECTED", "a changed backup file passed the checksum");
    return `${readable.length} records restored byte for byte; a changed file was rejected by the checksum.`;
  });

  await step(`Schema v1 records migrate to v${CURRENT_SCHEMA_VERSION}; approved v1 records are never rewritten`, () => {
    // Phase 4d-5 (G9): the first real migration, on real storage. A v1 record is a
    // current document with schemaVersion 1 (v2 and v3 only added optional fields and log kinds).
    const svc = core();
    const listed = svc.list();
    check(listed.ok, "listing failed");
    if (!listed.ok) return "";
    const draftSummary = listed.value.summaries.find((x) => x.status === "draft");
    const approvedSummary = listed.value.summaries.find((x) => x.status === "approved");
    check(!!draftSummary && !!approvedSummary, "need a stored draft and an approved version");
    if (!draftSummary || !approvedSummary) return "";
    const asV1 = (versionId: string, name: string) => {
      const g = svc.get(versionId);
      check(g.ok, `could not read ${versionId}`);
      if (!g.ok) throw new Error("unreachable");
      const record = { ...structuredClone(g.value.doc), schemaVersion: 1, layoutId: randomId(), versionId: randomId(), name };
      return { record, text: JSON.stringify(record), fingerprint: evaluationFingerprint(evaluateDocument(g.value.doc)) };
    };
    const draft = asV1(draftSummary.versionId, "Self-test v1 draft");
    const approved = asV1(approvedSummary.versionId, "Self-test v1 approved");
    const keyOf = (id: string) => `${prefix}layout.${id}`;
    store.setItem(keyOf(draft.record.versionId), draft.text);
    store.setItem(keyOf(approved.record.versionId), approved.text);

    const fresh = core();
    const relisted = fresh.list();
    check(relisted.ok, "listing failed after writing v1 records");
    const loaded = fresh.get(draft.record.versionId);
    check(loaded.ok, `the v1 draft could not be read: ${loaded.ok ? "" : loaded.error.message}`);
    if (!loaded.ok) return "";
    check(loaded.value.migratedFrom === 1 && loaded.value.doc.schemaVersion === CURRENT_SCHEMA_VERSION, "the v1 draft was not read as migrated to the current schema");
    check(canonicalJson({ ...loaded.value.doc, schemaVersion: 1 }) === canonicalJson(draft.record), "the migrated document differs from the v1 record (apart from the version)");
    check(evaluationFingerprint(evaluateDocument(loaded.value.doc)) === draft.fingerprint, "the engine result changed after migration");

    const saved = fresh.saveDraft({ ...loaded.value.doc, name: "Self-test v1 draft (saved as current)" }, loaded.value.doc.revision);
    check(saved.ok && saved.value.status === "saved", `saving the migrated draft failed: ${saved.ok ? saved.value.status : saved.error.message}`);
    const storedDraft = JSON.parse(store.getItem(keyOf(draft.record.versionId)) ?? "{}") as { schemaVersion?: unknown };
    check(storedDraft.schemaVersion === CURRENT_SCHEMA_VERSION, "the saved draft was not written with the current schema");
    check(store.getItem(`${prefix}backup.premigration.${draft.record.versionId}`) === draft.text, "the pre-migration backup does not hold the original v1 text");

    const approvedLoaded = fresh.get(approved.record.versionId);
    check(approvedLoaded.ok && approvedLoaded.value.migratedFrom === 1, "the approved v1 record was not read as migrated");
    const edit = fresh.createDraftFrom(approved.record.versionId, "edit");
    check(edit.ok && edit.value.schemaVersion === CURRENT_SCHEMA_VERSION, "the draft created from the approved v1 record is not the current schema");
    fresh.exportBackup();
    check(store.getItem(keyOf(approved.record.versionId)) === approved.text, "the approved v1 record's bytes changed");
    return `v1 draft read as v${CURRENT_SCHEMA_VERSION} with identical content and engine result; saved as v${CURRENT_SCHEMA_VERSION} with the original kept as a pre-migration backup; approved v1 record byte-identical after read, edit-draft and export.`;
  });

  await step("Storage full: the write is refused and nothing changes", () => {
    const svc = core();
    const base = created.map((c) => c.doc).find((d) => {
      const g = svc.get(d.versionId);
      return g.ok && g.value.doc.status === "draft";
    });
    check(!!base, "no draft to test with");
    if (!base) return "";
    // Browsers differ (desktop Chrome ≈ 5 M characters, some embedded browsers far more), so fill
    // the storage until the browser itself refuses, closing the gap with smaller and smaller chunks.
    const fillerPrefix = `${prefix}filler.`;
    const cap = options.fillCapChars ?? 160_000_000;
    let filled = 0;
    let size = 4_000_000;
    let n = 0;
    let quotaReached = false;
    while (size >= 512 && filled < cap) {
      try {
        rawStore.setItem(`${fillerPrefix}${n}`, "x".repeat(size));
        filled += size;
        n++;
      } catch (error) {
        if (!isQuotaError(error)) throw error;
        quotaReached = true;
        size = Math.floor(size / 2);
      }
    }
    try {
      check(quotaReached, `the browser accepted ${filled} characters without a quota error`);
      const layoutKeys = () => snapshot(store, `${prefix}layout`);
      const otherKeys = () => Object.fromEntries(Object.entries(snapshot(store, prefix)).filter(([k]) => !k.startsWith(fillerPrefix)));
      const before = canonicalJson(otherKeys());
      const created2 = svc.create({ ...base, layoutId: randomId(), versionId: randomId(), name: `${base.name} (copy)` });
      check(!created2.ok && created2.error.code === "QUOTA_EXCEEDED", `new layout: expected QUOTA_EXCEEDED, got ${created2.ok ? "success" : created2.error.code}`);
      const current = svc.get(base.versionId);
      check(current.ok, "could not read the draft");
      if (current.ok) {
        const saved = svc.saveDraft({ ...current.value.doc, name: `${current.value.doc.name} ${"y".repeat(20_000)}` }, current.value.doc.revision);
        check(!saved.ok && saved.error.code === "QUOTA_EXCEEDED", `draft save: expected QUOTA_EXCEEDED, got ${saved.ok ? "success" : saved.error.code}`);
      }
      check(canonicalJson(otherKeys()) === before, "storage changed after the failed writes");
      check(Object.keys(layoutKeys()).length > 0, "layouts disappeared");
      return `Browser refused writes after ${(filled / 1_000_000).toFixed(1)} M characters. A new layout and a draft save both returned QUOTA_EXCEEDED; every key byte-identical to before.`;
    } finally {
      for (let i = 0; i < n; i++) rawStore.removeItem(`${fillerPrefix}${i}`);
    }
  });

  await step("Clean up", () => {
    clear(store, prefix);
    check(ownKeys(store, prefix).length === 0, "self-test keys remain");
    return "All self-test keys removed; the app's own layouts were never touched.";
  });

  return steps;
}
