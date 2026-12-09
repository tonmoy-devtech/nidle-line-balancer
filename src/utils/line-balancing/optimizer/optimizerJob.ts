// ─── AI Suggest job (Phase 4c) ──────────────────────────────────────────────
// Composition only: the same three public objective calls, in the same order
// and with the same references, as generateAlternatives(), plus the engine's
// comparison. It adds progress reporting between objectives and contains no
// optimization logic. The limiting-rule check is a separate, on-demand job. A test proves equality with generateAlternatives() for
// every simulated style (docs/phase-4/phase-4c-scope.md §7.1, §20.5).
import { optimizeBestSkillFit, optimizeMaxOutput, optimizeMinManpower } from "./objectives.ts";
import { compareAlternatives } from "./layoutComparison.ts";
import { diagnoseLimitingRules, type RuleSensitivity } from "./ruleSensitivity.ts";
import { OPTIMIZER_STAGE_COUNT, type OptimizerJobResult } from "../../../types/pre-production/optimizerWorker.types.ts";
import type { OptimizationObjective, OptimizerInput } from "../../../types/pre-production/lineBalancingOptimizer.types.ts";

/** Called after each objective finishes, with that objective's engine label. */
export type JobProgress = (stage: OptimizationObjective, completed: number, total: number, label: string) => void;

export function runOptimizerJob(input: OptimizerInput, onProgress: JobProgress = () => {}): OptimizerJobResult {
  const maxOutput = optimizeMaxOutput(input);
  onProgress("maxOutput", 1, OPTIMIZER_STAGE_COUNT, maxOutput.label);
  const minManpower = optimizeMinManpower(input);
  onProgress("minManpower", 2, OPTIMIZER_STAGE_COUNT, minManpower.label);
  const bestFit = optimizeBestSkillFit(input, maxOutput);
  onProgress("bestSkillFit", 3, OPTIMIZER_STAGE_COUNT, bestFit.label);
  const alternatives = [maxOutput, minManpower, bestFit];
  return { alternatives, comparison: compareAlternatives(alternatives) };
}

/**
 * On-demand limiting-rule check: Maximum Output for this input (deterministic,
 * so the same layout AI Suggest showed) and its re-runs with each rule relaxed.
 */
export function runRuleCheckJob(input: OptimizerInput): RuleSensitivity {
  return diagnoseLimitingRules(input, optimizeMaxOutput(input));
}
