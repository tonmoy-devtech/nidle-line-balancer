// Message handling for the optimizer worker, separated from the worker global
// so it can be tested in Node. Every exception becomes an "error" response.
import { runOptimizerJob, runRuleCheckJob } from "../utils/line-balancing/optimizer/optimizerJob.ts";
import type { WorkerRequest, WorkerResponse } from "../types/pre-production/optimizerWorker.types.ts";

export function handleWorkerRequest(
  request: WorkerRequest,
  post: (response: WorkerResponse) => void,
  now: () => number,
  job: typeof runOptimizerJob = runOptimizerJob,
  ruleCheck: typeof runRuleCheckJob = runRuleCheckJob,
): void {
  const started = now();
  const requestId = typeof request?.requestId === "number" ? request.requestId : -1;
  try {
    if (request?.type === "ruleCheck" && request.input) {
      const result = ruleCheck(request.input);
      post({ type: "ruleCheckResult", requestId, result, elapsedMs: now() - started });
      return;
    }
    if (request?.type !== "run" || !request.input) throw new Error("Unknown request.");
    const result = job(request.input, (stage, completed, total, label) => {
      post({ type: "progress", requestId, stage, label, completed, total, elapsedMs: now() - started });
    });
    post({ type: "result", requestId, result, elapsedMs: now() - started });
  } catch (error) {
    post({ type: "error", requestId, message: error instanceof Error ? error.message : String(error) });
  }
}
