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
  {
    key: "manpowerTolerance",
    name: "Manpower tolerance",
    meaning: "Planned MP is the reference manpower. Every layout (AI Suggest and manual) must need between ⌈Planned MP × (1 − tolerance)⌉ and ⌊Planned MP × (1 + tolerance)⌋ people; e.g. 5 % gives 19–21 for Planned MP 20 and exactly 5 for Planned MP 5.",
    source: "Manpower policy",
    format: (r) => (r.manpowerTolerance === undefined ? "Not set" : `± ${pct(r.manpowerTolerance)}`),
  },
  {
    key: "mergedWorkstationMaxGap",
    name: "Operator proximity (merged and support workstations)",
    meaning: "One operator may run several workstations only if neighbouring ones are at most this many line positions apart (1 = direct neighbours); a support workstation must be as close to the nearest workstation where the supported operation is assigned. Line position follows the WS number: there is no floor-layout data yet, so a two-sided or U-shaped line is not modelled. AI Suggest never breaks it; on the board it is a warning.",
    source: "Provisional proximity model",
    format: (r) => (r.mergedWorkstationMaxGap === undefined ? "Not set" : r.mergedWorkstationMaxGap === 1 ? "Direct neighbours (1)" : `${r.mergedWorkstationMaxGap} positions`),
  },
];

export function describeDefaultRules(): { rule: RuleDescription; value: string }[] {
  return PROVISIONAL_RULE_CATALOG.map((rule) => ({ rule, value: rule.format(DEFAULT_PROVISIONAL_RULES) }));
}
