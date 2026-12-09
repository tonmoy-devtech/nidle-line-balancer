// AI Suggest worker hook (Phase 4c): one OptimizerClient per component,
// backed by the native Vite module worker; disposed on unmount.
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { OptimizerClient, type WorkerLike } from "../services/line-balancing/optimizerClient.ts";
import { RuleCheckClient } from "../services/line-balancing/ruleCheckClient.ts";

const createWorker = (): WorkerLike =>
  new Worker(new URL("../workers/optimizer.worker.ts", import.meta.url), { type: "module", name: "nlb-optimizer" }) as unknown as WorkerLike;

export function useOptimizerWorker() {
  const client = useMemo(() => new OptimizerClient({ createWorker }), []);
  useEffect(() => () => client.dispose(), [client]);
  const state = useSyncExternalStore(client.subscribe, client.getState, client.getState);
  return { state, client };
}

/** On-demand limiting-rule check in its own worker (simplification Phase 3); disposed on unmount. */
export function useRuleCheck() {
  const client = useMemo(() => new RuleCheckClient({ createWorker }), []);
  useEffect(() => () => client.dispose(), [client]);
  const state = useSyncExternalStore(client.subscribe, client.getState, client.getState);
  return { state, client };
}
