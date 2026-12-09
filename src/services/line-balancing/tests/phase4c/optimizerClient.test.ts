// Phase 4c — optimizer client with a fake worker and fake timers (C1–C10).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { OptimizerClient, resultFreshness, type WorkerLike } from "../../optimizerClient.ts";
import type { OptimizerJobResult, WorkerRequest, WorkerResponse } from "../../../../types/pre-production/optimizerWorker.types.ts";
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
  const timers: { fn: () => void; ms: number; cleared: boolean }[] = [];
  const client = new OptimizerClient({
    createWorker: () => { const w = new FakeWorker(); workers.push(w); return w; },
    setTimer: (fn, ms) => { const t = { fn, ms, cleared: false }; timers.push(t); return t; },
    clearTimer: (h) => { (h as { cleared: boolean }).cleared = true; },
    watchdogMs: 1000,
  });
  const states: string[] = [];
  client.subscribe(() => states.push(client.getState().status));
  return { client, workers, timers, states };
}

const input = { ob: [] } as unknown as OptimizerInput;
const result: OptimizerJobResult = { alternatives: [], comparison: [], ruleSensitivity: { baseline: { balanceEfficiencyPct: null, predictedOutput: null }, relaxations: [], limiting: null } };

describe("Phase 4c — C optimizer client", () => {
  it("C1: run → progress → result", () => {
    const { client, workers, timers } = harness();
    const id = client.run(input, "k1");
    assert.deepEqual(workers[0]!.sent, [{ type: "run", requestId: id, input }]);
    workers[0]!.emit({ type: "progress", requestId: id, stage: "maxOutput", label: "Maximum Production Output", completed: 1, total: 3, elapsedMs: 5 });
    const s = client.getState();
    assert.ok(s.status === "running" && s.stage === "maxOutput" && s.completed === 1);
    assert.deepEqual(s.status === "running" && s.finishedLabels, ["Maximum Production Output"]);
    workers[0]!.emit({ type: "result", requestId: id, result, elapsedMs: 9 });
    const done = client.getState();
    assert.ok(done.status === "done" && done.inputKey === "k1" && done.result === result);
    assert.equal(timers[0]!.cleared, true, "watchdog cleared");
  });

  it("C2: cancel terminates the worker and ignores later messages", () => {
    const { client, workers } = harness();
    const id = client.run(input, "k1");
    client.cancel();
    assert.equal(workers[0]!.terminated, true);
    assert.equal(client.getState().status, "cancelled");
    workers[0]!.emit({ type: "result", requestId: id, result, elapsedMs: 1 });
    assert.equal(client.getState().status, "cancelled");
  });

  it("C3: a second run supersedes the first; the first's messages are ignored", () => {
    const { client, workers } = harness();
    const first = client.run(input, "k1");
    const firstWorker = workers[0]!;
    const second = client.run(input, "k2");
    assert.equal(firstWorker.terminated, true);
    firstWorker.emit({ type: "result", requestId: first, result, elapsedMs: 1 });
    assert.equal(client.getState().status, "running");
    workers[1]!.emit({ type: "result", requestId: second, result, elapsedMs: 1 });
    const s = client.getState();
    assert.ok(s.status === "done" && s.requestId === second && s.inputKey === "k2");
    // A stray message with the right id but from the old worker can't arrive: its handlers were removed.
    assert.equal(firstWorker.onmessage, null);
  });

  it("C4/C5/C6: error message, worker crash and unclonable data all fail cleanly", () => {
    for (const trigger of [
      (w: FakeWorker, id: number) => w.emit({ type: "error", requestId: id, message: "bad input" }),
      (w: FakeWorker) => w.onerror?.({ message: "SyntaxError" }),
      (w: FakeWorker) => w.onmessageerror?.({}),
    ]) {
      const { client, workers } = harness();
      const id = client.run(input, "k");
      trigger(workers[0]!, id);
      const s = client.getState();
      assert.equal(s.status, "failed");
      assert.equal(workers[0]!.terminated, true);
      // The next run starts a fresh worker.
      client.run(input, "k");
      assert.equal(workers.length, 2);
    }
  });

  it("C7: the watchdog stops a hung worker", () => {
    const { client, workers, timers } = harness();
    client.run(input, "k");
    assert.equal(timers[0]!.ms, 1000);
    timers[0]!.fn();
    const s = client.getState();
    assert.ok(s.status === "failed" && /did not finish within 1 s/.test(s.message));
    assert.equal(workers[0]!.terminated, true);
  });

  it("a watchdog from a superseded run does nothing", () => {
    const { client, timers } = harness();
    client.run(input, "k1");
    client.run(input, "k2");
    timers[0]!.fn();
    assert.equal(client.getState().status, "running");
  });

  it("C8: a worker that cannot be created fails; the next run retries", () => {
    let attempts = 0;
    const client = new OptimizerClient({
      createWorker: () => { attempts++; if (attempts === 1) throw new Error("Worker is not defined"); return new FakeWorker(); },
      setTimer: () => 0, clearTimer: () => {},
    });
    client.run(input, "k");
    const s = client.getState();
    assert.ok(s.status === "failed" && /Manual start is still available/.test(s.message));
    client.run(input, "k");
    assert.equal(client.getState().status, "running");
  });

  it("C9: a result is current only for the inputs it was computed from", () => {
    const { client, workers } = harness();
    assert.equal(resultFreshness(client.getState(), "k1"), "none");
    const id = client.run(input, "k1");
    assert.equal(resultFreshness(client.getState(), "k1"), "none");
    workers[0]!.emit({ type: "result", requestId: id, result, elapsedMs: 1 });
    assert.equal(resultFreshness(client.getState(), "k1"), "current");
    assert.equal(resultFreshness(client.getState(), "k2"), "stale");
  });

  it("C10: D9 blockers refuse the run without starting a worker", () => {
    const { client, workers } = harness();
    client.run(input, "k", [{ code: "MANUAL_SMV_UNCONFIRMED", message: "WS1 …" }]);
    const s = client.getState();
    assert.ok(s.status === "blocked" && s.issues.length === 1);
    assert.equal(workers.length, 0);
  });

  it("reset and dispose terminate a running job", () => {
    const { client, workers } = harness();
    client.run(input, "k");
    client.reset();
    assert.equal(client.getState().status, "idle");
    assert.equal(workers[0]!.terminated, true);
    client.run(input, "k");
    client.dispose();
    assert.equal(workers[1]!.terminated, true);
  });
});
