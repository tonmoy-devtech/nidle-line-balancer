// Simplification Phase 3 — the limiting-rule check runs only on demand, in its
// own worker request, with the same safety rules as AI Suggest.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RuleCheckClient } from "../../ruleCheckClient.ts";
import type { WorkerLike } from "../../optimizerClient.ts";
import { handleWorkerRequest } from "../../../../workers/optimizerWorkerHandler.ts";
import { runOptimizerJob, runRuleCheckJob } from "../../../../utils/line-balancing/optimizer/optimizerJob.ts";
import { optimizeMaxOutput } from "../../../../utils/line-balancing/optimizer/objectives.ts";
import { diagnoseLimitingRules, type RuleSensitivity } from "../../../../utils/line-balancing/optimizer/ruleSensitivity.ts";
import { toyInput } from "../../../../utils/line-balancing/tests/phase3/phase3Fixtures.ts";
import type { WorkerRequest, WorkerResponse } from "../../../../types/pre-production/optimizerWorker.types.ts";
import type { OptimizerInput } from "../../../../types/pre-production/lineBalancingOptimizer.types.ts";

class FakeWorker implements WorkerLike {
  onmessage: WorkerLike["onmessage"] = null;
  onerror: WorkerLike["onerror"] = null;
  onmessageerror: WorkerLike["onmessageerror"] = null;
  sent: WorkerRequest[] = [];
  terminated = false;
  postMessage(m: WorkerRequest) { this.sent.push(m); }
  terminate() { this.terminated = true; }
  emit(data: WorkerResponse) { this.onmessage?.({ data }); }
}

function harness() {
  const workers: FakeWorker[] = [];
  const timers: { fn: () => void; cleared: boolean }[] = [];
  const client = new RuleCheckClient({
    createWorker: () => { const w = new FakeWorker(); workers.push(w); return w; },
    setTimer: (fn) => { const t = { fn, cleared: false }; timers.push(t); return t; },
    clearTimer: (h) => { (h as { cleared: boolean }).cleared = true; },
    watchdogMs: 1000,
  });
  return { client, workers, timers };
}

const input = { ob: [] } as unknown as OptimizerInput;
const sensitivity: RuleSensitivity = { baseline: { balanceEfficiencyPct: 70, predictedOutput: 100 }, relaxations: [], limiting: null };

describe("Simplification Phase 3 — AI Suggest no longer runs the rule check", () => {
  it("the AI Suggest job result has alternatives and comparison only", () => {
    const job = runOptimizerJob(toyInput(6));
    assert.deepEqual(Object.keys(job).sort(), ["alternatives", "comparison"]);
  });
  it("the on-demand job equals the diagnosis of this input's own Maximum Output", () => {
    const i = toyInput(6);
    assert.deepStrictEqual(runRuleCheckJob(i), diagnoseLimitingRules(i, optimizeMaxOutput(i)));
  });
  it("the worker answers a ruleCheck request with ruleCheckResult (and never with AI Suggest progress)", () => {
    const posted: WorkerResponse[] = [];
    let ran = false;
    handleWorkerRequest({ type: "ruleCheck", requestId: 4, input }, (r) => posted.push(r), () => 0,
      () => { throw new Error("AI Suggest must not run"); },
      () => { ran = true; return sensitivity; });
    assert.equal(ran, true);
    assert.deepEqual(posted, [{ type: "ruleCheckResult", requestId: 4, result: sensitivity, elapsedMs: 0 }]);
  });
  it("an exception in the rule check becomes an error response", () => {
    const posted: WorkerResponse[] = [];
    handleWorkerRequest({ type: "ruleCheck", requestId: 5, input }, (r) => posted.push(r), () => 0, runOptimizerJob, () => { throw new Error("boom"); });
    assert.deepEqual(posted, [{ type: "error", requestId: 5, message: "boom" }]);
  });
});

describe("Simplification Phase 3 — rule check client", () => {
  it("run → ruleCheck request → done with the result for that input key", () => {
    const { client, workers, timers } = harness();
    client.run(input, "k1");
    assert.equal(client.getState().status, "running");
    const sent = workers[0]!.sent[0]!;
    assert.equal(sent.type, "ruleCheck");
    workers[0]!.emit({ type: "ruleCheckResult", requestId: sent.requestId, result: sensitivity, elapsedMs: 12 });
    assert.deepEqual(client.getState(), { status: "done", inputKey: "k1", result: sensitivity, elapsedMs: 12 });
    assert.equal(workers[0]!.terminated, true);
    assert.equal(timers[0]!.cleared, true);
  });
  it("a newer run terminates the older worker; the old reply is ignored", () => {
    const { client, workers } = harness();
    client.run(input, "old");
    const oldId = workers[0]!.sent[0]!.requestId;
    client.run(input, "new");
    assert.equal(workers[0]!.terminated, true);
    workers[0]!.emit({ type: "ruleCheckResult", requestId: oldId, result: sensitivity, elapsedMs: 1 });
    assert.deepEqual(client.getState(), { status: "running", inputKey: "new" });
  });
  it("cancel stops the worker and returns to idle; a late reply changes nothing", () => {
    const { client, workers } = harness();
    client.run(input, "k");
    const id = workers[0]!.sent[0]!.requestId;
    client.cancel();
    assert.equal(workers[0]!.terminated, true);
    workers[0]!.emit({ type: "ruleCheckResult", requestId: id, result: sensitivity, elapsedMs: 1 });
    assert.deepEqual(client.getState(), { status: "idle" });
  });
  it("the watchdog stops a hung check with a clear message", () => {
    const { client, workers, timers } = harness();
    client.run(input, "k");
    timers[0]!.fn();
    const s = client.getState();
    assert.ok(s.status === "failed" && /did not finish within 1 s/.test(s.message));
    assert.equal(workers[0]!.terminated, true);
  });
  it("a worker error response fails the check", () => {
    const { client, workers } = harness();
    client.run(input, "k");
    workers[0]!.emit({ type: "error", requestId: workers[0]!.sent[0]!.requestId, message: "bad input" });
    const s = client.getState();
    assert.ok(s.status === "failed" && s.message.includes("bad input"));
  });
});
