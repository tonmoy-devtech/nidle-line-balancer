// ─── Which provisional rule limits balance efficiency? (engine 1.1.0) ───────
// The provisional rules (Phase 2 assumptions) can cost a lot of balance: on the
// simulated Polo style, Maximum Output went from 67 % to 81 % balance
// efficiency with relaxed rules. This diagnosis re-runs Maximum Output with ONE
// rule relaxed at a time (same input, same evaluation budget), then with all of
// them relaxed together, and reports the engine's balance efficiency and
// predicted output for each. The single relaxation with the largest gain is
// the limiting rule. Nothing is applied: it only tells the user which rule to
// discuss with the business or to change for this run.
import { EPSILON } from "../lineBalancingConstants.ts";
import { optimizeMaxOutput } from "./objectives.ts";
import { resolveRules } from "./provisionalRules.ts";
import type { LayoutAlternative, OptimizerInput, ProvisionalRules } from "../../../types/pre-production/lineBalancingOptimizer.types.ts";

/** How much each rule is relaxed for the diagnosis. */
export const RELAX_STEP = {
  maxOperationsPerWorkstation: 1,
  maxPartsPerWorkstation: 1,
  minSkillPerformance: 0.1,
} as const;

/** Smallest balance-efficiency gain (percentage points) reported as a real limit, not noise. */
export const MIN_LIMITING_GAIN_PCT = 0.05;

export type RelaxedRuleKey = "maxOperationsPerWorkstation" | "maxPartsPerWorkstation" | "minSkillPerformance" | "enforceTraining" | "allowMissingSkill" | "all";

export interface RuleRelaxationResult {
  key: RelaxedRuleKey;
  label: string;
  /** Rule value now and when relaxed, as text. */
  from: string;
  to: string;
  feasible: boolean;
  balanceEfficiencyPct: number | null;
  predictedOutput: number | null;
  /** Balance-efficiency change versus the run's own Maximum Output (percentage points). */
  balanceGainPct: number | null;
  predictedOutputGain: number | null;
}

export interface RuleSensitivity {
  baseline: { balanceEfficiencyPct: number | null; predictedOutput: number | null };
  relaxations: RuleRelaxationResult[];
  /** The single rule whose relaxation gains the most balance efficiency (> MIN_LIMITING_GAIN_PCT), else null. */
  limiting: Exclude<RelaxedRuleKey, "all"> | null;
}

interface Relaxation {
  key: Exclude<RelaxedRuleKey, "all">;
  label: string;
  from: string;
  to: string;
  patch: Partial<ProvisionalRules>;
}

const pct = (x: number) => `${Math.round(x * 100)} %`;

/** The relaxations that actually loosen the given rules (a rule already at its loosest is skipped). */
export function relaxationsFor(rules: ProvisionalRules): Relaxation[] {
  const out: Relaxation[] = [
    {
      key: "maxOperationsPerWorkstation",
      label: "Maximum operations per workstation",
      from: String(rules.maxOperationsPerWorkstation),
      to: String(rules.maxOperationsPerWorkstation + RELAX_STEP.maxOperationsPerWorkstation),
      patch: { maxOperationsPerWorkstation: rules.maxOperationsPerWorkstation + RELAX_STEP.maxOperationsPerWorkstation },
    },
    {
      key: "maxPartsPerWorkstation",
      label: "Maximum parts per workstation",
      from: String(rules.maxPartsPerWorkstation),
      to: String(rules.maxPartsPerWorkstation + RELAX_STEP.maxPartsPerWorkstation),
      patch: { maxPartsPerWorkstation: rules.maxPartsPerWorkstation + RELAX_STEP.maxPartsPerWorkstation },
    },
  ];
  if (rules.minSkillPerformance > EPSILON) {
    const to = Math.max(0, rules.minSkillPerformance - RELAX_STEP.minSkillPerformance);
    out.push({ key: "minSkillPerformance", label: "Minimum machine skill", from: pct(rules.minSkillPerformance), to: pct(to), patch: { minSkillPerformance: to } });
  }
  if (rules.enforceTraining) {
    out.push({ key: "enforceTraining", label: "Training-required operations", from: "Enforced", to: "Not enforced", patch: { enforceTraining: false } });
  }
  if (!rules.allowMissingSkill) {
    out.push({ key: "allowMissingSkill", label: "Operator without a skill record", from: "Not allowed", to: "Allowed", patch: { allowMissingSkill: true } });
  }
  return out;
}

function resultOf(key: RelaxedRuleKey, label: string, from: string, to: string, alt: LayoutAlternative, base: RuleSensitivity["baseline"]): RuleRelaxationResult {
  const k = alt.status === "ok" ? alt.evaluation?.metrics.kpis ?? null : null;
  const balance = k?.balanceEfficiencyPct ?? null;
  const predicted = k?.predictedOutput ?? null;
  return {
    key, label, from, to,
    feasible: alt.status === "ok",
    balanceEfficiencyPct: balance,
    predictedOutput: predicted,
    balanceGainPct: balance === null || base.balanceEfficiencyPct === null ? null : balance - base.balanceEfficiencyPct,
    predictedOutputGain: predicted === null || base.predictedOutput === null ? null : predicted - base.predictedOutput,
  };
}

/**
 * Re-runs Maximum Output with each provisional rule relaxed on its own, then
 * all together. `maxOutput` is the run's own Maximum Output (the baseline).
 */
export function diagnoseLimitingRules(input: OptimizerInput, maxOutput: LayoutAlternative): RuleSensitivity {
  const rules = resolveRules(input.rules);
  const k = maxOutput.status === "ok" ? maxOutput.evaluation?.metrics.kpis ?? null : null;
  const baseline = { balanceEfficiencyPct: k?.balanceEfficiencyPct ?? null, predictedOutput: k?.predictedOutput ?? null };
  const list = relaxationsFor(rules);
  const relaxations = list.map((r) =>
    resultOf(r.key, r.label, r.from, r.to, optimizeMaxOutput({ ...input, rules: { ...rules, ...r.patch } }), baseline));
  if (list.length > 1) {
    const all = Object.assign({}, rules, ...list.map((r) => r.patch)) as ProvisionalRules;
    relaxations.push(resultOf("all", "All of the above together", "Current rules", "All relaxed", optimizeMaxOutput({ ...input, rules: all }), baseline));
  }
  let limiting: RuleSensitivity["limiting"] = null;
  let best = MIN_LIMITING_GAIN_PCT;
  for (const r of relaxations) {
    if (r.key === "all" || r.balanceGainPct === null) continue;
    if (r.balanceGainPct > best + EPSILON) {
      best = r.balanceGainPct;
      limiting = r.key;
    }
  }
  return { baseline, relaxations, limiting };
}
