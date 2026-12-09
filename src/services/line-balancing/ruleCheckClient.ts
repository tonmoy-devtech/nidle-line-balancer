// ─── On-demand limiting-rule check (simplification Phase 3) ─────────────────
// Runs "which provisional rule limits balance efficiency" in its own worker,
// only when the user asks. Same safety rules as OptimizerClient, kept small:
// one job at a time, a newer request or cancel terminates the worker, only the
// latest request's reply is applied, a watchdog stops a hung worker.
import { OPTIMIZER_WATCHDOG_MS, type OptimizerClientDeps, type WorkerLike } from "./optimizerClient.ts";
import type { OptimizerInput } from "../../types/pre-production/lineBalancingOptimizer.types.ts";
import type { WorkerResponse } from "../../types/pre-production/optimizerWorker.types.ts";
import type { RuleSensitivity } from "../../utils/line-balancing/optimizer/ruleSensitivity.ts";

export type RuleCheckState =
  | { status: "idle" }
  | { status: "running"; inputKey: string }
  | { status: "done"; inputKey: string; result: RuleSensitivity; elapsedMs: number }
  | { status: "failed"; inputKey: string; message: string };

export class RuleCheckClient {
  private worker: WorkerLike | null = null;
  private latest = 0;
  private timer: unknown = null;
  private state: RuleCheckState = { status: "idle" };
  private readonly listeners = new Set<() => void>();
  private readonly deps: Required<OptimizerClientDeps>;

  constructor(deps: OptimizerClientDeps) {
    this.deps = {
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
      watchdogMs: OPTIMIZER_WATCHDOG_MS,
      ...deps,
    };
  }

  getState = (): RuleCheckState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(next: RuleCheckState) {
    this.state = next;
    for (const l of this.listeners) l();
  }

  private stop() {
    if (this.timer !== null) this.deps.clearTimer(this.timer);
    this.timer = null;
    if (this.worker) {
      this.worker.onmessage = null;
      this.worker.onerror = null;
      this.worker.onmessageerror = null;
      try {
        this.worker.terminate();
      } catch {
        /* already gone */
      }
    }
    this.worker = null;
  }

  private fail(requestId: number, inputKey: string, message: string) {
    if (requestId !== this.latest) return;
    this.stop();
    this.set({ status: "failed", inputKey, message });
  }

  run(input: OptimizerInput, inputKey: string): void {
    const requestId = ++this.latest;
    this.stop();
    let worker: WorkerLike;
    try {
      worker = this.deps.createWorker();
    } catch (error) {
      this.set({ status: "failed", inputKey, message: `The rule check cannot start a background worker (${error instanceof Error ? error.message : String(error)}).` });
      return;
    }
    this.worker = worker;
    worker.onmessage = (event) => this.onMessage(requestId, inputKey, event.data);
    worker.onerror = (event) => this.fail(requestId, inputKey, `The rule check stopped unexpectedly${event?.message ? `: ${event.message}` : "."}`);
    worker.onmessageerror = () => this.fail(requestId, inputKey, "The rule check's result could not be received.");
    this.timer = this.deps.setTimer(() => this.fail(requestId, inputKey, `The rule check did not finish within ${Math.round(this.deps.watchdogMs / 1000)} s and was stopped.`), this.deps.watchdogMs);
    this.set({ status: "running", inputKey });
    try {
      worker.postMessage({ type: "ruleCheck", requestId, input });
    } catch (error) {
      this.fail(requestId, inputKey, `The inputs could not be sent to the rule check (${error instanceof Error ? error.message : String(error)}).`);
    }
  }

  private onMessage(requestId: number, inputKey: string, message: WorkerResponse) {
    if (!message || requestId !== this.latest || message.requestId !== requestId || this.state.status !== "running") return;
    if (message.type === "ruleCheckResult") {
      this.stop();
      this.set({ status: "done", inputKey, result: message.result, elapsedMs: message.elapsedMs });
    } else if (message.type === "error") {
      this.fail(requestId, inputKey, `The rule check reported an error: ${message.message}`);
    }
  }

  cancel(): void {
    if (this.state.status !== "running") return;
    this.latest++;
    this.stop();
    this.set({ status: "idle" });
  }

  dispose(): void {
    this.latest++;
    this.stop();
    this.listeners.clear();
  }
}
