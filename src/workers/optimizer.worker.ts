// AI Suggest Web Worker (Phase 4c). Runs the local TypeScript optimizer off the
// UI thread. No network, no external service.
/// <reference lib="webworker" />
import { handleWorkerRequest } from "./optimizerWorkerHandler.ts";
import type { WorkerRequest } from "../types/pre-production/optimizerWorker.types.ts";

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = (event: MessageEvent<WorkerRequest>) => {
  handleWorkerRequest(event.data, (response) => scope.postMessage(response), () => performance.now());
};
