// Phase 4f — saved-layouts listing, table operations, dashboard counts, review
// checklist and the approval workflow through the existing service.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evaluateDocument } from "../../evaluationContext.ts";
import { initEditor, layoutDocumentReducer } from "../../layoutDocumentReducer.ts";
import { applyEdit } from "../../layoutEdits.ts";
import {
  dashboardStats, DEFAULT_FILTER, filterFromParams, filterRows, filterToParams, loadLayoutListing, pageOf, reviewChecklist, sortRows, styleOptions, type LayoutListing,
} from "../../savedLayouts.ts";
import { allDocs, allFeaturesDoc, feasibleDoc, setup } from "../phase4b/phase4bFixtures.ts";
import type { LayoutDocument } from "../../../../types/pre-production/lineBalancingUi.types.ts";

const AT = "2026-11-30T09:00:00.000Z";
const feasible = () => allDocs().filter((d) => evaluateDocument(d).feasible).map((d) => structuredClone(d));

/** Storage with three styles' drafts, one approved version with a v2 draft, and one corrupt record. */
async function populated() {
  const env = setup();
  const docs = feasible().slice(0, 3);
  for (const d of docs) assert.equal(env.core.create(d).ok, true);
  const approved = env.core.approve(docs[0]!.versionId, 1, { by: "IE Lead", note: "ok" });
  assert.ok(approved.ok);
  const draft2 = env.core.createDraftFrom(docs[0]!.versionId, "edit");
  assert.ok(draft2.ok);
  env.store.setItem("nlb.layout.broken", "{ not json");
  const listed = await loadLayoutListing(env.core);
  assert.ok(listed.ok);
  return { env, docs, listing: (listed as { ok: true; value: LayoutListing }).value, draft2: (draft2 as { ok: true; value: LayoutDocument }).value };
}

describe("Phase 4f — saved layouts listing", () => {
  it("rows come from the repository with the engine's KPIs; corrupt records are reported, not dropped silently", async () => {
    const { listing, docs, draft2 } = await populated();
    assert.equal(listing.rows.length, 4);
    assert.equal(listing.problems.length, 1);
    assert.equal(listing.problems[0]!.versionId, "broken");
    for (const r of listing.rows) {
      const doc = r.summary.versionId === draft2.versionId ? draft2 : docs.find((d) => d.versionId === r.summary.versionId)!;
      const e = evaluateDocument(doc);
      assert.equal(r.predictedOutput, e.metrics.kpis.predictedOutput);
      assert.equal(r.feasible, e.feasible);
      assert.equal(r.plannedMP, doc.layout.settings.plannedMP);
      assert.equal(r.targetOutput, doc.layout.settings.targetOutputPerHour);
    }
    const approvedRow = listing.rows.find((r) => r.summary.status === "approved")!;
    assert.equal(approvedRow.approvedBy, "IE Lead");
    assert.equal(approvedRow.latest, false, "v2 draft is the latest of that layout");
    assert.equal(listing.rows.find((r) => r.summary.versionId === draft2.versionId)!.latest, true);
  });

  it("a storage failure is returned as an error, never thrown", async () => {
    const env = setup({}, { unavailable: true });
    const r = await loadLayoutListing(env.core);
    assert.equal(r.ok, false);
  });

  it("empty storage gives an empty listing and an all-zero dashboard", async () => {
    const r = await loadLayoutListing(setup().core);
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.deepEqual(r.value.rows, []);
    const s = dashboardStats(r.value);
    assert.deepEqual([s.layouts, s.versions, s.drafts, s.approved, s.archived, s.unreadable, s.recent.length, s.lastUpdated], [0, 0, 0, 0, 0, 0, 0, null]);
  });
});

describe("Phase 4f — table operations", () => {
  it("search matches name, style, line and ids (case-insensitive)", async () => {
    const { listing, docs } = await populated();
    const name = docs[1]!.name;
    assert.deepEqual(filterRows(listing.rows, { ...DEFAULT_FILTER, query: name.toUpperCase() }).map((r) => r.summary.name), [name]);
    assert.equal(filterRows(listing.rows, { ...DEFAULT_FILTER, query: docs[2]!.layoutId }).length, 1);
    assert.equal(filterRows(listing.rows, { ...DEFAULT_FILTER, query: "zzz-no-match" }).length, 0);
  });

  it("status, style and version-history filters; archived hidden unless asked", async () => {
    const { listing, docs, env } = await populated();
    assert.equal(filterRows(listing.rows, { ...DEFAULT_FILTER, status: "approved" }).length, 1);
    assert.equal(filterRows(listing.rows, { ...DEFAULT_FILTER, status: "draft" }).length, 3);
    const style = docs[1]!.styleId;
    assert.ok(filterRows(listing.rows, { ...DEFAULT_FILTER, styleId: style }).every((r) => r.summary.styleId === style));
    assert.ok(styleOptions(listing.rows).some((o) => o.id === style));
    const history = filterRows(listing.rows, { ...DEFAULT_FILTER, layoutId: docs[0]!.layoutId });
    assert.deepEqual(history.map((r) => r.summary.versionNo).sort(), [1, 2]);
    assert.equal(env.core.setArchived(docs[2]!.versionId, true).ok, true);
    const again = await loadLayoutListing(env.core);
    assert.ok(again.ok);
    if (!again.ok) return;
    assert.equal(filterRows(again.value.rows, DEFAULT_FILTER).length, 3);
    assert.equal(filterRows(again.value.rows, { ...DEFAULT_FILTER, showArchived: true }).length, 4);
  });

  it("filters round-trip through the URL; unknown values fall back to defaults", () => {
    const f = { query: "polo", status: "approved" as const, styleId: "STY-POLO-01", layoutId: "lay-1", showArchived: true };
    assert.deepEqual(filterFromParams(filterToParams(f)), f);
    assert.equal(filterToParams(DEFAULT_FILTER).toString(), "");
    assert.deepEqual(filterFromParams(new URLSearchParams("status=bogus")), DEFAULT_FILTER);
  });

  it("sorting: ascending / descending, empty values last, stable ties; paging", async () => {
    const { listing } = await populated();
    const byMp = sortRows(listing.rows, { key: "plannedMP", dir: "asc" }).map((r) => r.plannedMP);
    assert.deepEqual(byMp, [...byMp].sort((a, b) => a - b));
    const desc = sortRows(listing.rows, { key: "plannedMP", dir: "desc" }).map((r) => r.plannedMP);
    assert.deepEqual(desc, [...byMp].reverse().sort((a, b) => b - a));
    const withNull = listing.rows.map((r, i) => (i === 0 ? { ...r, predictedOutput: null } : r));
    for (const dir of ["asc", "desc"] as const) assert.equal(sortRows(withNull, { key: "predictedOutput", dir }).at(-1)!.predictedOutput, null);
    const p = pageOf([1, 2, 3, 4, 5], 2, 2);
    assert.deepEqual([p.items, p.page, p.pages], [[3, 4], 2, 3]);
    assert.equal(pageOf([1, 2], 9, 2).page, 1, "out-of-range page is clamped");
  });
});

describe("Phase 4f — dashboard", () => {
  it("counts equal the repository records and update after save and approval", async () => {
    const { env, docs, listing, draft2 } = await populated();
    let s = dashboardStats(listing);
    assert.deepEqual([s.layouts, s.versions, s.drafts, s.approved, s.unreadable], [3, 4, 3, 1, 1]);
    assert.equal(s.drafts + s.approved, s.versions);
    assert.equal(s.recent[0]!.summary.updatedAt, s.lastUpdated);
    // Save a draft, then approve another: counts follow storage.
    const saved = env.core.saveDraft({ ...draft2, name: "Renamed" }, draft2.revision);
    assert.ok(saved.ok && saved.value.status === "saved");
    assert.ok(env.core.approve(docs[1]!.versionId, 1, { by: "QA", note: "" }).ok);
    const after = await loadLayoutListing(env.core);
    assert.ok(after.ok);
    if (!after.ok) return;
    s = dashboardStats(after.value);
    assert.deepEqual([s.versions, s.drafts, s.approved], [4, 2, 2]);
    assert.ok(s.recent.some((r) => r.summary.name === "Renamed"));
  });
});

describe("Phase 4f — review checklist and approval", () => {
  it("a saved feasible draft can be approved; unsaved changes or an approved version cannot", () => {
    const doc = feasibleDoc();
    const e = evaluateDocument(doc);
    assert.equal(reviewChecklist(doc, e, false).canApprove, true);
    assert.equal(reviewChecklist(doc, e, true).canApprove, false);
    assert.equal(reviewChecklist({ ...doc, status: "approved" }, e, false).canApprove, false);
  });

  it("D9: an unconfirmed Manual SMV blocks approval in the checklist and in the service", () => {
    const doc = allFeaturesDoc();
    const raised = layoutDocumentReducer(initEditor(doc), { type: "edit", edit: { kind: "unassignOperation", seq: 4, wsId: "ws-5" }, at: AT }).doc;
    assert.equal(raised.manualSmvReviews.length, 1);
    const list = reviewChecklist(raised, evaluateDocument(raised), false);
    assert.equal(list.canApprove, false);
    assert.ok(list.blocking.some((b) => b.code === "MANUAL_SMV_UNCONFIRMED"));
    const { core, store } = setup();
    assert.equal(core.create({ ...raised }).ok, true);
    const before = store.snapshot();
    const r = core.approve(raised.versionId, 1, { by: "IE", note: "" });
    assert.equal(!r.ok && r.error.code, "UNRESOLVED_REVIEWS");
    assert.deepEqual(store.snapshot(), before, "nothing written");
  });

  it("an infeasible layout is blocked; a failed approval writes nothing", () => {
    const doc = feasibleDoc();
    const ws = doc.layout.workstations[0]!;
    const broken = applyEdit(doc.layout, { kind: "setAvailableMinutes", wsId: ws.id, minutes: 0 });
    assert.ok(broken.ok);
    if (!broken.ok) return;
    const bad = { ...doc, layout: broken.layout };
    const e = evaluateDocument(bad);
    assert.equal(e.feasible, false);
    assert.ok(reviewChecklist(bad, e, false).blocking.some((b) => b.code === "NOT_FEASIBLE"));
    const { core, store } = setup();
    assert.equal(core.create(bad).ok, true);
    const before = store.snapshot();
    const r = core.approve(bad.versionId, 1, { by: "IE", note: "" });
    assert.equal(!r.ok && r.error.code, "NOT_FEASIBLE");
    assert.deepEqual(store.snapshot(), before);
  });

  it("approval stores the typed approver, note and time; the version becomes immutable; duplicates and stale revisions are refused", () => {
    const doc = feasibleDoc();
    const { core, store } = setup();
    assert.equal(core.create(doc).ok, true);
    assert.equal(core.approve(doc.versionId, 1, { by: "  ", note: "" }).ok, false, "blank approver refused");
    const r = core.approve(doc.versionId, 1, { by: "Rahim (IE)", note: "Line 1 trial" });
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.equal(r.value.status, "approved");
    assert.equal(r.value.approval?.by, "Rahim (IE)");
    assert.equal(r.value.approval?.note, "Line 1 trial");
    assert.ok(!Number.isNaN(Date.parse(r.value.approval?.at ?? "")));
    assert.equal(r.value.changeLog.at(-1)!.kind, "approved");
    const bytes = store.getItem(`nlb.layout.${doc.versionId}`);
    assert.equal(core.approve(doc.versionId, 2, { by: "Again", note: "" }).ok, false, "duplicate approval refused");
    assert.equal(core.approve(doc.versionId, 1, { by: "Stale", note: "" }).ok, false, "stale revision refused");
    assert.equal(core.saveDraft({ ...r.value, name: "changed" }, r.value.revision).ok, false, "approved cannot be saved over");
    const edited = layoutDocumentReducer(initEditor(r.value), { type: "edit", edit: { kind: "setAvailableMinutes", wsId: doc.layout.workstations[0]!.id, minutes: 30 }, at: AT });
    assert.equal(edited.lastError?.code, "IMMUTABLE");
    assert.equal(store.getItem(`nlb.layout.${doc.versionId}`), bytes);
    const draft = core.createDraftFrom(doc.versionId, "edit");
    assert.ok(draft.ok && draft.value.status === "draft" && draft.value.versionNo === 2);
    assert.equal(store.getItem(`nlb.layout.${doc.versionId}`), bytes, "a new draft never touches the approved version");
  });
});
