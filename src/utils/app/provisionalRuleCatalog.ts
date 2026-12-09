// ─── Human descriptions of the PROVISIONAL rules (Phase 4a, read-only) ──────
// Values are never typed here: they are read from the optimizer's
// DEFAULT_PROVISIONAL_RULES and formatted for display only.
import { DEFAULT_PROVISIONAL_RULES } from "../line-balancing/optimizer/provisionalRules.ts";
import type { ProvisionalRules } from "../../types/pre-production/lineBalancingOptimizer.types.ts";

export interface RuleDescription {
  key: keyof ProvisionalRules;
  name: string;
  meaning: string;
  source: string;
  format: (rules: ProvisionalRules) => string;
}

const pct = (x: number) => `${Math.round(x * 100)} %`;

export const PROVISIONAL_RULE_CATALOG: readonly RuleDescription[] = [
  {
    key: "assemblyPartNames",
    name: "Assembly-chain part names",
    meaning: "Operations of these parts (or without a part) form the main sewing chain; every other part is prepared separately and joins it later.",
    source: "Phase 2 assumption 1",
    format: (r) => r.assemblyPartNames.join(", "),
  },
  {
    key: "enforceTraining",
    name: "Training-required operations",
    meaning: "An operation marked TR may only be given to an operator trained for it.",
    source: "Phase 2 assumption 4",
    format: (r) => (r.enforceTraining ? "Enforced" : "Not enforced"),
  },
  {
    key: "minSkillPerformance",
    name: "Minimum machine skill",
    meaning: "An operator needs at least this performance on a station's machine type. Helper and manual operations are exempt.",
    source: "Phase 2 assumption 5",
    format: (r) => `${pct(r.minSkillPerformance)} of standard`,
  },
  {
    key: "allowMissingSkill",
    name: "Operator without a skill record",
    meaning: "An operator with no skill record for a station's machine. One rule for manual layouts and AI Suggest: either an error everywhere or allowed everywhere.",
    source: "Phase 2 assumption 5",
    format: (r) => (r.allowMissingSkill ? "Allowed" : "Not allowed (error)"),
  },
  {
    key: "maxOperationsPerWorkstation",
    name: "Maximum operations per workstation",
    meaning: "Assigned and support operations counted together.",
    source: "Phase 2 assumption 6",
    format: (r) => `${r.maxOperationsPerWorkstation}`,
  },
  {
    key: "maxPartsPerWorkstation",
    name: "Maximum parts per workstation",
    meaning: "Distinct garment parts handled on one workstation.",
    source: "Phase 2 assumption 6",
    format: (r) => `${r.maxPartsPerWorkstation}`,
  },
  {
    key: "bestFitAllowedOutputLoss",
    name: "Best Skill Fit allowed output loss",
    meaning: "Best Skill Fit may lower predicted output by at most this share versus Maximum Output, in exchange for safer operators.",
    source: "Phase 3",
    format: (r) => pct(r.bestFitAllowedOutputLoss),
  },
];

/** Provisional assumptions that are built into the method rather than configurable. */
export const FIXED_PROVISIONAL_ASSUMPTIONS: readonly { name: string; meaning: string; source: string }[] = [
  {
    name: "Cautious precedence inference",
    meaning: "An assembly operation waits for every feeder part not yet joined. Where that is too strict, a typed dependency (Dep) overrides it.",
    source: "Phase 2 assumption 2",
  },
  {
    name: "Line flows in workstation order",
    meaning: "WS1 to the last WS: a predecessor must start on the same or an earlier workstation.",
    source: "Phase 2 assumption 3",
  },
  {
    name: "Machine utilisation KPI",
    meaning: "Machine busy time per piece ÷ (machine stations × bottleneck). A new Phase 3 KPI, not an approved NIDLE formula.",
    source: "Phase 3",
  },
];

export function describeDefaultRules(): { rule: RuleDescription; value: string }[] {
  return PROVISIONAL_RULE_CATALOG.map((rule) => ({ rule, value: rule.format(DEFAULT_PROVISIONAL_RULES) }));
}
