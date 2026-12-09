// Phase 4c — worker job equivalence with generateAlternatives (J1–J5, §20.5 item 3).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LINE_BALANCING_DATASET as D } from "../../../../static-data/line-balancing/index.ts";
import { generateAlternatives } from "../../optimizer/objectives.ts";
import { compareAlternatives } from "../../optimizer/layoutComparison.ts";
import { optimizerInputForStyle } from "../../optimizer/optimizerInput.ts";
import { runOptimizerJob } from "../../optimizer/optimizerJob.ts";
import { handleWorkerRequest } from "../../../../workers/optimizerWorkerHandler.ts";
import type { LayoutAlternative, OptimizerInput } from "../../../../types/pre-production/lineBalancingOptimizer.types.ts";
import type { WorkerResponse } from "../../../../types/pre-production/optimizerWorker.types.ts";

const settingsFor = (mp: number, target: number | null) =>
  ({ plannedMP: mp, balanceTolerancePct: 10, targetEfficiencyPct: 85, targetOutputPerHour: target, expectedNptPct: 5, supportMode: "minutes" as const });

const inputs: { name: string; input: OptimizerInput }[] = D.styles.flatMap((s) => [
  { name: `${s.item} (target 100)`, input: optimizerInputForStyle(D, s.id, "L01", settingsFor(s.ob.length, 100)) },
  { name: `${s.item} (no target)`, input: optimizerInputForStyle(D, s.id, "L02", settingsFor(s.ob.length - 2, null)) },
]);

/** Every meaningful field, compared one by one (so a failure names the field), then as a whole. */
function assertAlternativeEqual(actual: LayoutAlternative, expected: LayoutAlternative, label: string) {
  const fields: (keyof LayoutAlternative)[] = [
    "objective", "label", "status", "reason", "plan", "assignment", "layout", "evaluation",
    "optimality", "skillFit", "machineUtilizationPct", "explanations", "decisions", "stats",
  ];
  for (const f of fields) assert.deepStrictEqual(actual[f], expected[f], `${label}: ${String(f)}`);
  assert.equal(actual.evaluation?.feasible, expected.evaluation?.feasible, `${label}: feasible`);
  assert.deepStrictEqual(
    actual.layout?.workstations.map((w) => [w.no, w.operator, w.assignOps.map((r) => r.seq), w.supportOps.map((r) => r.seq)]),
    expected.layout?.workstations.map((w) => [w.no, w.operator, w.assignOps.map((r) => r.seq), w.supportOps.map((r) => r.seq)]),
    `${label}: workstation and operator assignments`,
  );
  assert.deepStrictEqual(actual, expected, `${label}: whole alternative`);
}

describe("Phase 4c — J worker job equals generateAlternatives", () => {
  for (const { name, input } of inputs) {
    it(`J1/J4: ${name}: every field, comparison, and after structuredClone`, () => {
      const expected = generateAlternatives(input);
      const job = runOptimizerJob(input);
      assert.equal(job.alternatives.length, 3);
      job.alternatives.forEach((alt, i) => assertAlternativeEqual(alt, expected[i] as LayoutAlternative, `${name} #${i}`));
      assert.deepStrictEqual(job.comparison, compareAlternatives(expected));
      // J3: what the worker actually posts is a structured clone.
      const cloned = structuredClone(job);
      cloned.alternatives.forEach((alt, i) => assertAlternativeEqual(alt, expected[i] as LayoutAlternative, `${name} #${i} (cloned)`));
      assert.deepStrictEqual(cloned.comparison, job.comparison);
    });
  }

  it("covers feasible and infeasible results, proven and heuristic notes across the inputs", () => {
    const all = inputs.flatMap(({ input }) => runOptimizerJob(input).alternatives);
    assert.ok(all.some((a) => a.status === "ok"));
    assert.ok(all.some((a) => a.optimality.provenOptimal === false));
    // infeasible and notRun (Minimum Manpower without a target) always carry a reason; ok is always feasible.
    assert.ok(all.every((a) => a.status !== "ok" ? typeof a.reason === "string" && a.reason.length > 0 : a.evaluation?.feasible === true));
  });

  it("J2: three progress events, in engine order", () => {
    const events: [string, number, number, string][] = [];
    const job = runOptimizerJob(inputs[0]!.input, (stage, completed, total, label) => events.push([stage, completed, total, label]));
    assert.deepEqual(events, [
      ["maxOutput", 1, 3, job.alternatives[0]!.label],
      ["minManpower", 2, 3, job.alternatives[1]!.label],
      ["bestSkillFit", 3, 3, job.alternatives[2]!.label],
    ]);
  });
});

describe("Phase 4c — worker message handler", () => {
  it("posts progress then the result, with the request id", () => {
    const posted: WorkerResponse[] = [];
    let t = 0;
    handleWorkerRequest({ type: "run", requestId: 7, input: inputs[2]!.input }, (r) => posted.push(r), () => (t += 10));
    assert.deepEqual(posted.map((p) => p.type), ["progress", "progress", "progress", "result"]);
    assert.ok(posted.every((p) => p.requestId === 7));
    const result = posted.at(-1);
    assert.ok(result?.type === "result");
    if (result?.type === "result") assert.deepStrictEqual(result.result, runOptimizerJob(inputs[2]!.input));
  });

  it("J5: an exception inside the job becomes an error response; unknown requests too", () => {
    const posted: WorkerResponse[] = [];
    handleWorkerRequest({ type: "run", requestId: 3, input: inputs[0]!.input }, (r) => posted.push(r), () => 0, () => {
      throw new Error("boom");
    });
    assert.deepEqual(posted, [{ type: "error", requestId: 3, message: "boom" }]);
    const unknown: WorkerResponse[] = [];
    handleWorkerRequest({ type: "nope" } as never, (r) => unknown.push(r), () => 0);
    assert.equal(unknown[0]?.type, "error");
  });
});
