// Editable OB SMV (Operations table): setOperationSmv edit and SMV input parsing.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyEdit } from "../../layoutEdits.ts";
import { computeLayoutMetrics } from "../../layoutMetrics.ts";
import { parseOperationSmv } from "../../fieldParsing.ts";
import { baseLayout, ref, ws } from "../lineBalancingFixtures.ts";
import { deepFreeze } from "../phase4b/phase4bFixtures.ts";

describe("setOperationSmv", () => {
  it("changes only that operation's SMV, exactly as given, without mutating the input", () => {
    const before = deepFreeze(baseLayout());
    const r = applyEdit(before, { kind: "setOperationSmv", seq: 3, smv: 0.275 });
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.equal(r.layout.ob.find((o) => o.seq === 3)!.smv, 0.275);
    assert.deepEqual(r.layout.ob.filter((o) => o.seq !== 3), before.ob.filter((o) => o.seq !== 3));
    assert.deepEqual(r.layout.workstations, before.workstations);
    assert.match(r.effects.map((e) => ("message" in e ? e.message : "")).join(" "), /SMV changed from 0\.25 to 0\.275/);
  });

  it("the engine recomputes from the new SMV", () => {
    const l = baseLayout();
    const total = (x: typeof l) => x.ob.reduce((s, o) => s + o.smv, 0);
    const r = applyEdit(l, { kind: "setOperationSmv", seq: 2, smv: 0.9 });
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.ok(Math.abs(total(r.layout) - total(l) - 0.3) < 1e-9);
    const m = computeLayoutMetrics(r.layout);
    assert.ok(!m.warnings.some((w) => w.code === "INVALID_SMV"));
  });

  it("lists sections whose Manual SMV covers the operation; the M-SMV itself is kept", () => {
    const l = baseLayout();
    l.workstations[4] = ws(5, { assign: [ref(4, { manualSmv: 0.2 }), ref(5, { manualSmv: 0.2 })], mcType: "SNLS" });
    const r = applyEdit(l, { kind: "setOperationSmv", seq: 4, smv: 0.12 });
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.match(r.effects.map((e) => ("message" in e ? e.message : "")).join(" "), /WS5 assigned M-SMV 0\.2 is kept/);
    assert.deepEqual(r.layout.workstations[4]!.assignOps.map((x) => x.manualSmv), [0.2, 0.2]);
  });

  it("refuses unknown operations, unchanged values and numbers JSON cannot store", () => {
    const l = baseLayout();
    assert.equal(applyEdit(l, { kind: "setOperationSmv", seq: 99, smv: 1 }).ok, false);
    assert.equal(applyEdit(l, { kind: "setOperationSmv", seq: 1, smv: 0.3 }).ok, false);
    assert.equal(applyEdit(l, { kind: "setOperationSmv", seq: 1, smv: Number.NaN }).ok, false);
    assert.equal(applyEdit(l, { kind: "setOperationSmv", seq: 1, smv: Infinity }).ok, false);
  });
});

describe("parseOperationSmv", () => {
  it("accepts more than 0 up to 100, never rounding", () => {
    assert.deepEqual(parseOperationSmv("0.1234"), { ok: true, value: 0.1234 });
    assert.deepEqual(parseOperationSmv(" 100 "), { ok: true, value: 100 });
  });
  it("refuses empty, non-numbers, 0, negatives and more than 100", () => {
    for (const t of ["", "abc", "0", "-0", "-1", "100.01"]) assert.equal(parseOperationSmv(t).ok, false, t);
  });
});
