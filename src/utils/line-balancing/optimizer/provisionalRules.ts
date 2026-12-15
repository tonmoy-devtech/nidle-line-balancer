// ─── PROVISIONAL rules ──────────────────────────────────────────────────────
// Every value below is a Phase 2 / Phase 3 ASSUMPTION awaiting business
// confirmation (docs/phase-2 §5, docs/phase-3). They are configurable per call
// and must not be presented as approved business rules.
import { ASSEMBLY_PART_NAMES, DEFAULT_CONSTRAINT_LIMITS } from "../lineBalancingConstants.ts";
import type { ProvisionalRules } from "../../../types/pre-production/lineBalancingOptimizer.types.ts";

export const DEFAULT_PROVISIONAL_RULES: Readonly<ProvisionalRules> = Object.freeze({
  assemblyPartNames: [...ASSEMBLY_PART_NAMES],
  enforceTraining: true,
  minSkillPerformance: DEFAULT_CONSTRAINT_LIMITS.minSkillPerformance,
  maxOperationsPerWorkstation: DEFAULT_CONSTRAINT_LIMITS.maxOperationsPerWorkstation,
  maxPartsPerWorkstation: DEFAULT_CONSTRAINT_LIMITS.maxPartsPerWorkstation,
  bestFitAllowedOutputLoss: 0.05,
  allowMissingSkill: DEFAULT_CONSTRAINT_LIMITS.allowMissingSkill,
  // Manpower policy: headcount may differ from Planned MP by at most 5 % (manpowerPolicy.ts).
  manpowerTolerance: 0.05,
  // Operator proximity (PROVISIONAL flow-order model): merged WS must be direct neighbours on the line.
  mergedWorkstationMaxGap: 1,
});

export function resolveRules(overrides: Partial<ProvisionalRules> | undefined): ProvisionalRules {
  return { ...DEFAULT_PROVISIONAL_RULES, ...overrides, assemblyPartNames: [...(overrides?.assemblyPartNames ?? DEFAULT_PROVISIONAL_RULES.assemblyPartNames)] };
}
