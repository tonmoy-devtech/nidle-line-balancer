// ─── Machine-skill rule (one rule for manual and AI layouts) ────────────────
// PROVISIONAL (Phase 2 assumption 5). Used by validateLayoutConstraints (every
// layout on the board) and by the optimizer's operator assignment (AI Suggest),
// so both always agree on who may run a machine:
//   • skill ≥ minimum            → ok
//   • skill < minimum            → below (error)
//   • no valid skill record      → missing: an error, unless the run's rules
//                                  set allowMissingSkill, then allowed everywhere.
// Duplicate records: the first VALID one (finite, > 0) is used, everywhere.
import { normalizeMcType, normalizeOperator, positiveOrNull } from "./lineBalancingValidation.ts";
import type { MachineSkillRecord } from "../../types/pre-production/lineBalancing.types.ts";

export type SkillVerdict = "ok" | "below" | "missing" | "allowedMissing";

const key = (operatorId: string, mcType: string) => `${operatorId}\u0000${normalizeMcType(mcType)}`;

export interface SkillIndex {
  get(operatorId: string, mcType: string): number | undefined;
}

export function buildSkillIndex(records: readonly MachineSkillRecord[] | null | undefined): SkillIndex {
  const map = new Map<string, number>();
  for (const r of records ?? []) {
    const operator = normalizeOperator(r.operatorId);
    const perf = positiveOrNull(r.performance);
    if (operator === null || perf === null || normalizeMcType(r.mcType) === "") continue;
    const k = key(operator, r.mcType);
    if (!map.has(k)) map.set(k, perf);
  }
  return { get: (operatorId, mcType) => map.get(key(operatorId.trim(), mcType)) };
}

export function skillVerdict(skill: number | undefined, minSkillPerformance: number, allowMissingSkill: boolean): SkillVerdict {
  if (skill === undefined) return allowMissingSkill ? "allowedMissing" : "missing";
  return skill < minSkillPerformance ? "below" : "ok";
}

/** Skill margin (skill − minimum). A missing record that the rules allow counts as exactly at the minimum. */
export function skillMarginOf(skill: number | undefined, minSkillPerformance: number, allowMissingSkill: boolean): number {
  if (skill === undefined) return allowMissingSkill ? 0 : -minSkillPerformance;
  return skill - minSkillPerformance;
}
