// Phase 2 — integrity of the simulated dataset (it must be internally
// consistent and rich enough for every style before an optimizer uses it).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LINE_BALANCING_DATASET as D, inventoryForLine } from "../../../../static-data/line-balancing/index.ts";
import { seededRandom } from "../../../../static-data/line-balancing/seededRandom.ts";
import { buildPrecedenceGraph } from "../../precedence.ts";
import { FREE_TYPES } from "../../lineBalancingConstants.ts";
import { WarningCollector } from "../../lineBalancingValidation.ts";

const helperCodes = new Set([...FREE_TYPES, ...D.machineTypes.filter((m) => m.isHelper).map((m) => m.code)]);
const machineCodes = new Set(D.machineTypes.map((m) => m.code));
const present = D.operators.filter((o) => o.present);

describe("Simulated dataset — identity", () => {
  it("is flagged as simulated", () => assert.equal(D.isSimulated, true));
  it("has the five required styles", () => {
    assert.deepEqual(D.styles.map((s) => s.item), ["Polo Shirt", "T-Shirt", "Hoodie", "Trouser", "Jacket"]);
    assert.equal(new Set(D.styles.map((s) => s.id)).size, 5);
  });
  it("has 12 lines and 60 operators with unique ids", () => {
    assert.equal(D.lines.length, 12);
    assert.equal(D.operators.length, 60);
    assert.equal(new Set(D.operators.map((o) => o.id)).size, 60);
  });
  it("the seeded generator is deterministic", () => {
    const a = seededRandom(42);
    const b = seededRandom(42);
    for (let i = 0; i < 100; i++) assert.equal(a(), b());
  });
});

for (const style of D.styles) {
  describe(`Simulated dataset — ${style.item} OB`, () => {
    it("has unique, contiguous sequences 1..n", () => {
      assert.deepEqual(style.ob.map((o) => o.seq), Array.from({ length: style.ob.length }, (_, i) => i + 1));
    });
    it("every operation has a positive SMV, a known machine type and a part", () => {
      for (const op of style.ob) {
        assert.ok(Number.isFinite(op.smv) && op.smv > 0, `seq ${op.seq} SMV`);
        assert.ok(machineCodes.has(op.mcType), `seq ${op.seq} machine ${op.mcType}`);
        assert.ok((op.part?.partName ?? "").length > 0, `seq ${op.seq} part`);
      }
    });
    it("dependencies are valid and the precedence graph is acyclic", () => {
      const warnings = new WarningCollector();
      const graph = buildPrecedenceGraph(style.ob, warnings);
      assert.deepEqual(warnings.items, []);
      assert.ok(graph.topologicalOrder);
      assert.equal(graph.topologicalOrder.length, style.ob.length);
    });
  });
}

describe("Simulated dataset — resources cover every style", () => {
  it("skills and history are well-formed (performance > 0, whole-number samples)", () => {
    for (const s of D.machineSkills) assert.ok(s.performance > 0 && s.performance <= 1.2, `${s.operatorId} ${s.mcType}`);
    for (const h of D.operationHistory) {
      assert.ok(h.performance > 0);
      assert.ok(Number.isInteger(h.sampleCount) && h.sampleCount >= 0);
    }
  });
  it("history contains records on both sides of the 30-sample rule (exercises Q3)", () => {
    assert.ok(D.operationHistory.some((h) => h.sampleCount < 30));
    assert.ok(D.operationHistory.some((h) => h.sampleCount >= 30));
  });
  it("attendance is realistic (80–95 % present)", () => {
    const rate = present.length / D.operators.length;
    assert.ok(rate >= 0.8 && rate <= 0.95, `present rate ${rate}`);
  });
  it("every machine type has enough present operators with skill ≥ 0.70 for any style", () => {
    for (const mc of machineCodes) {
      if (helperCodes.has(mc)) continue;
      const need = Math.max(...D.styles.map((s) => s.ob.filter((o) => o.mcType === mc).length));
      const have = present.filter((o) => D.machineSkills.some((k) => k.operatorId === o.id && k.mcType === mc && k.performance >= 0.7)).length;
      assert.ok(have >= need, `${mc}: need ${need}, have ${have}`);
    }
  });
  it("every training-required operation has at least 2 present trained operators", () => {
    for (const op of D.styles.flatMap((s) => s.ob.filter((o) => o.isTrainingRequired))) {
      const trained = present.filter((o) => o.trainedOperations.includes(op.operation)).length;
      assert.ok(trained >= 2, `${op.operation}: ${trained}`);
    }
  });
  it("every line owns enough machines for a one-operation-per-WS layout of every style", () => {
    for (const line of D.lines) {
      const inv = inventoryForLine(line.id);
      for (const mc of machineCodes) {
        if (helperCodes.has(mc)) continue;
        const need = Math.max(...D.styles.map((s) => s.ob.filter((o) => o.mcType === mc).length));
        assert.ok((inv[mc] ?? 0) >= need, `${line.id} ${mc}: need ${need}, have ${inv[mc] ?? 0}`);
      }
    }
  });
});
