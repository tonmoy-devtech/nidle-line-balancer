// ─── Optimizer worker client (Phase 4c) ─────────────────────────────────────
// Owns the worker's lifecycle: one job at a time, increasing request ids,
// cancellation by termination, error / crash / watchdog handling, and the
// rule that only the latest request's messages are ever applied.
// Spec: docs/phase-4/phase-4c-scope.md §7.3–§7.5.
import type { OptimizationObjective, OptimizerInput } from "../../types/pre-production/lineBalancingOptimizer.types.ts";
import { OPTIMIZER_STAGE_COUNT, type OptimizerJobResult, type WorkerRequest, type WorkerResponse } from "../../types/pre-production/optimizerWorker.types.ts";
import type { BlockingIssue } from "../../utils/line-balancing/layoutReadiness.ts";

/** D6: a hung worker is stopped after this long (measured runs take 75–545 ms). */
export const OPTIMIZER_WATCHDOG_MS = 30_000;

export interface WorkerLike {
  postMessage(message: WorkerRequest): void;
  terminate(): void;
  onmessage: ((event: { data: WorkerResponse }) => void) | null;
  onerror: ((event: { message?: string }) => void) | null;
  onmessageerror: ((event: unknown) => void) | null;
}

export type OptimizerState =
  | { status: "idle" }
  | { status: "blocked"; issues: BlockingIssue[] }
  | { status: "running"; requestId: number; inputKey: string; stage: OptimizationObjective | null; finishedLabels: string[]; completed: number; total: number; elapsedMs: number }
  | { status: "done"; requestId: number; inputKey: string; result: OptimizerJobResult; elapsedMs: number }
  | { status: "cancelled"; requestId: number }
  | { status: "failed"; requestId: number; message: string };

export interface OptimizerClientDeps {
  createWorker: () => WorkerLike;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  watchdogMs?: number;
}

export class OptimizerClient {
  private worker: WorkerLike | null = null;
  private latest = 0;
  private timer: unknown = null;
  private state: OptimizerState = { status: "idle" };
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

  getState = (): OptimizerState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(next: OptimizerState) {
    this.state = next;
    for (const l of this.listeners) l();
  }

  private stopTimer() {
    if (this.timer !== null) this.deps.clearTimer(this.timer);
    this.timer = null;
  }

  private killWorker() {
    this.stopTimer();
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

  private fail(requestId: number, message: string) {
    if (requestId !== this.latest) return;
    this.killWorker();
    this.set({ status: "failed", requestId, message });
  }

  /**
   * Starts a run. A running job is terminated first (superseded). `blockers`
   * (D9 Manual SMV reviews) refuse the run without starting a worker.
   */
  run(input: OptimizerInput, inputKey: string, blockers: readonly BlockingIssue[] = []): number {
    const requestId = ++this.latest;
    this.killWorker();
    if (blockers.length > 0) {
      this.set({ status: "blocked", issues: [...blockers] });
      return requestId;
    }
    let worker: WorkerLike;
    try {
      worker = this.deps.createWorker();
    } catch (error) {
      this.set({ status: "failed", requestId, message: `AI Suggest cannot start a background worker in this browser (${error instanceof Error ? error.message : String(error)}). Manual start is still available.` });
      return requestId;
    }
    this.worker = worker;
    worker.onmessage = (event) => this.onMessage(event.data);
    worker.onerror = (event) => this.fail(requestId, `The optimizer stopped unexpectedly${event?.message ? `: ${event.message}` : "."}`);
    worker.onmessageerror = () => this.fail(requestId, "The optimizer's result could not be received.");
    this.timer = this.deps.setTimer(() => this.fail(requestId, `The optimizer did not finish within ${Math.round(this.deps.watchdogMs / 1000)} s and was stopped.`), this.deps.watchdogMs);
    this.set({ status: "running", requestId, inputKey, stage: null, finishedLabels: [], completed: 0, total: OPTIMIZER_STAGE_COUNT, elapsedMs: 0 });
    try {
      worker.postMessage({ type: "run", requestId, input });
    } catch (error) {
      this.fail(requestId, `The inputs could not be sent to the optimizer (${error instanceof Error ? error.message : String(error)}).`);
    }
    return requestId;
  }

  private onMessage(message: WorkerResponse) {
    const s = this.state;
    // Only the latest, still-running request may change the state.
    if (!message || message.requestId !== this.latest || s.status !== "running" || s.requestId !== message.requestId) return;
    if (message.type === "progress") {
      this.set({ ...s, stage: message.stage, finishedLabels: [...s.finishedLabels, message.label], completed: message.completed, total: message.total, elapsedMs: message.elapsedMs });
    } else if (message.type === "result") {
      this.stopTimer();
      this.set({ status: "done", requestId: s.requestId, inputKey: s.inputKey, result: message.result, elapsedMs: message.elapsedMs });
    } else if (message.type === "error") {
      this.fail(s.requestId, `The optimizer reported an error: ${message.message}`);
    }
  }

  /** Terminates a running job; its partial results are discarded (D5). */
  cancel(): void {
    const s = this.state;
    if (s.status !== "running") return;
    this.latest++;
    this.killWorker();
    this.set({ status: "cancelled", requestId: s.requestId });
  }

  /** Clears a finished / failed / cancelled state. */
  reset(): void {
    if (this.state.status === "running") this.cancel();
    this.latest++;
    this.set({ status: "idle" });
  }

  dispose(): void {
    this.latest++;
    this.killWorker();
    this.listeners.clear();
  }
}

export type ResultFreshness = "none" | "current" | "stale";

/** §7.5: a result may be used only for the inputs it was computed from. */
export function resultFreshness(state: OptimizerState, currentInputKey: string): ResultFreshness {
  if (state.status !== "done") return "none";
  return state.inputKey === currentInputKey ? "current" : "stale";
}
