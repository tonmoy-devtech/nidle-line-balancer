// Audit §1/§2 — every one of the 29 formulas, three-way agreement:
//   hand-derived exact value  ==  independent exact oracle  ≈  engine (float)
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { exact, FORMULA_CASES } from "./formulaVerificationCases.ts";

/** Relative tolerance for float vs exact comparison (≈ 4 500 × machine epsilon). */
export const REL_TOL = 1e-12;

export function relativeError(actual: number, expected: number): number {
  return Math.abs(actual - expected) / Math.max(1, Math.abs(expected));
}

describe("Audit: all 29 formulas verified three ways", () => {
  it("covers F1–F29 exactly once each", () => {
    assert.deepEqual(FORMULA_CASES.map((c) => c.id), Array.from({ length: 29 }, (_, i) => `F${i + 1}`));
  });

  for (const c of FORMULA_CASES) {
    for (const check of c.checks) {
      it(`${c.id} ${c.name} — ${check.label}: expected ${check.expected}`, () => {
        const expected = exact(check.expected);
        assert.ok(check.oracle !== null, "oracle produced a value");
        assert.equal(check.oracle.cmp(expected), 0,
          `oracle ${check.oracle.toString()} ≠ hand-derived ${expected.toString()}`);
        assert.ok(check.engine !== null, "engine produced a value");
        const err = relativeError(check.engine, expected.toNumber());
        assert.ok(err <= REL_TOL, `engine ${check.engine} vs exact ${expected.toNumber()} (relative error ${err})`);
      });
    }
  }
});
