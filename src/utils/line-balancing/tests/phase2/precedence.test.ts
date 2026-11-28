// Phase 2 — precedence: Dep parsing, part + sequence inference, explicit
// overrides, invalid dependencies and cycles.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildPrecedenceGraph, isAssemblyPart, parseDependency } from "../../precedence.ts";
import { WarningCollector } from "../../lineBalancingValidation.ts";
import { STYLES } from "../../../../static-data/line-balancing/styles.ts";
import type { OBOperation } from "../../../../types/pre-production/lineBalancing.types.ts";

const opx = (seq: number, part: string | null, dep: string | null = null): OBOperation => ({
  seq, operation: `Op ${seq}`, mcType: "SNLS", smv: 0.3, dep,
  ...(part === null ? {} : { part: { id: null, partName: part } }),
});
const graphOf = (ob: OBOperation[]) => {
  const warnings = new WarningCollector();
  const graph = buildPrecedenceGraph(ob, warnings);
  return { graph, warnings: warnings.items, preds: (seq: number) => [...(graph.predecessors.get(seq) ?? [])] };
};

describe("parseDependency", () => {
  it("parses comma, space and semicolon lists, de-duplicated", () => {
    assert.deepEqual(parseDependency("3,5").seqs, [3, 5]);
    assert.deepEqual(parseDependency(" 3 ; 5 ,3 ").seqs, [3, 5]);
  });
  it("blank, null and 'null' mean no explicit dependency", () => {
    for (const v of ["", "  ", "null", "NULL", null, undefined]) assert.deepEqual(parseDependency(v), { seqs: [], invalidTokens: [] });
  });
  it("reports tokens that are not sequence numbers", () => {
    assert.deepEqual(parseDependency("3,a,4.5"), { seqs: [3], invalidTokens: ["a", "4.5"] });
  });
});

describe("isAssemblyPart", () => {
  it("Assembly / Body Assembly / Finishing (any case) and missing parts are the assembly chain", () => {
    for (const p of ["Assembly", "body assembly", "FINISHING", "", null, undefined]) assert.equal(isAssemblyPart(p), true, String(p));
  });
  it("preparation parts are feeders", () => {
    for (const p of ["Collar", "Sleeve", "Front Pocket"]) assert.equal(isAssemblyPart(p), false, p);
  });
});

describe("Precedence inference from part + sequence", () => {
  // Collar 1→2, Sleeve 3, Assembly 4, Assembly 5, Pocket 6, Assembly 7, op 8 without part (assembly)
  const ob = [opx(1, "Collar"), opx(2, "Collar"), opx(3, "Sleeve"), opx(4, "Assembly"), opx(5, "Assembly"),
    opx(6, "Pocket"), opx(7, "Assembly"), opx(8, null)];
  const { graph, preds, warnings } = graphOf(ob);

  it("feeder parts chain by sequence", () => {
    assert.deepEqual(preds(1), []);
    assert.deepEqual(preds(2), [1]);
    assert.deepEqual(preds(3), []);
    assert.deepEqual(preds(6), []);
  });
  it("the first assembly op joins every feeder finished before it", () => assert.deepEqual(preds(4), [2, 3]));
  it("later assembly ops follow the assembly chain and join new feeders", () => {
    assert.deepEqual(preds(5), [4]);
    assert.deepEqual(preds(7), [5, 6]);
    assert.deepEqual(preds(8), [7], "an op without a part continues the assembly chain");
  });
  it("all inferred, no warnings, valid flow order", () => {
    assert.ok([...graph.source.values()].every((s) => s === "inferred"));
    assert.deepEqual(warnings, []);
    assert.deepEqual(graph.topologicalOrder, [1, 2, 3, 4, 5, 6, 7, 8]);
  });
});

describe("Explicit dependencies (IE override)", () => {
  it("replace inference; feeders they list count as joined; others stay pending", () => {
    const { preds, graph } = graphOf([opx(1, "Collar"), opx(2, "Collar"), opx(3, "Sleeve"), opx(4, "Assembly", "2"), opx(5, "Assembly")]);
    assert.deepEqual(preds(4), [2]);
    assert.equal(graph.source.get(4), "explicit");
    assert.deepEqual(preds(5), [3, 4], "Sleeve (3) was not joined by op 4, so op 5 joins it");
  });
  it("self, unknown and malformed dependencies are errors and fall back to inference", () => {
    const { preds, warnings } = graphOf([opx(1, "Collar"), opx(2, "Collar", "2"), opx(3, "Collar", "99"), opx(4, "Collar", "x")]);
    assert.equal(warnings.filter((w) => w.code === "INVALID_DEPENDENCY").length, 3);
    assert.deepEqual(preds(2), [1]);
    assert.deepEqual(preds(3), [2]);
    assert.deepEqual(preds(4), [3]);
  });
  it("a cycle is reported, with no flow order", () => {
    const { graph, warnings } = graphOf([opx(1, "Assembly", "3"), opx(2, "Assembly"), opx(3, "Assembly")]);
    assert.ok(warnings.some((w) => w.code === "PRECEDENCE_CYCLE" && w.severity === "error"));
    assert.equal(graph.topologicalOrder, null);
    assert.deepEqual(graph.cycleSeqs, [1, 2, 3]);
  });
});

describe("Precedence of the simulated styles", () => {
  it("Polo: feeders, explicit joins and inferred assembly chain", () => {
    const polo = STYLES.find((s) => s.item === "Polo Shirt");
    assert.ok(polo);
    const { preds, graph } = graphOf(polo.ob);
    assert.deepEqual(preds(2), [1], "Placket chain");
    assert.deepEqual(preds(9), [3], "explicit: Placket Attach after Placket Box Stitch");
    assert.deepEqual(preds(13), [7, 12], "explicit: Sleeve Attach after Sleeve Hem and Neck Tape");
    assert.deepEqual(preds(14), [13], "inferred: Side Seam after Sleeve Attach");
    assert.deepEqual(preds(16), [15], "Finishing continues the assembly chain");
    assert.equal(graph.source.get(14), "inferred");
  });
  for (const style of STYLES) {
    it(`${style.item}: every predecessor comes before its operation in the flow order`, () => {
      const { graph } = graphOf(style.ob);
      const order = graph.topologicalOrder;
      assert.ok(order);
      const pos = new Map(order.map((s, i) => [s, i]));
      for (const [seq, ps] of graph.predecessors) for (const p of ps) assert.ok((pos.get(p) ?? 0) < (pos.get(seq) ?? 0), `${p} → ${seq}`);
    });
  }
});
