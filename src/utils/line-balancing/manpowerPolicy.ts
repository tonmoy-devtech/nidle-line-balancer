// ─── Manpower policy: controlled flexibility around Planned MP ──────────────
// Planned MP is the REFERENCE manpower. A layout's headcount may differ from it
// only within an approved tolerance (business rule `manpowerTolerance`, default
// in DEFAULT_PROVISIONAL_RULES — the one place the value lives). The allowed
// integer range is conservative:
//   min = ⌈Planned MP × (1 − tolerance)⌉,  max = ⌊Planned MP × (1 + tolerance)⌋
// e.g. Planned MP 20, 5 % → 19–21; Planned MP 5, 5 % → 5–5.
//
// The headcount checked is Layout MP (people): one person per active operator
// unit (a merged group is one person; a half-time standalone workstation still
// needs one person; unstaffed positions count). It is NOT Layout MP
// (positions, minutes ÷ 60) and NOT the number of named operators.
//
// Never adjusts a layout: a headcount outside the range is reported, nothing
// is added or removed to make it fit.
import { EPSILON } from "./lineBalancingConstants.ts";
import type { EngineWarning } from "../../types/pre-production/lineBalancing.types.ts";

export interface ManpowerRange {
  plannedMP: number;
  tolerance: number;
  min: number;
  max: number;
}

/**
 * The allowed headcount range, or null when there is nothing to check against:
 * Planned MP missing, not a positive whole number (already reported as
 * INVALID_PLANNED_MP), or an invalid tolerance. ε absorbs floating-point error
 * at exact edges (20 × 0.95 must give 19, not 20).
 */
export function manpowerRange(plannedMP: number | null | undefined, tolerance: number | null | undefined): ManpowerRange | null {
  if (typeof plannedMP !== "number" || !Number.isInteger(plannedMP) || plannedMP < 1) return null;
  if (typeof tolerance !== "number" || !Number.isFinite(tolerance) || tolerance < 0 || tolerance >= 1) return null;
  const min = Math.max(1, Math.ceil(plannedMP * (1 - tolerance) - EPSILON));
  const max = Math.floor(plannedMP * (1 + tolerance) + EPSILON);
  return { plannedMP, tolerance, min, max };
}

export const tolerancePctText = (tolerance: number): string => `${+(tolerance * 100).toFixed(2)} %`;

/** "19–21 people (Planned MP 20 ± 5 %)"; a single value when min = max. */
export function describeManpowerRange(r: ManpowerRange): string {
  const span = r.min === r.max ? `${r.min}` : `${r.min}–${r.max}`;
  return `${span} ${r.max === 1 ? "person" : "people"} (Planned MP ${r.plannedMP} ± ${tolerancePctText(r.tolerance)})`;
}

export type ManpowerStatus = "below" | "within" | "above";

export function manpowerStatus(people: number, r: ManpowerRange): ManpowerStatus {
  return people < r.min ? "below" : people > r.max ? "above" : "within";
}

/**
 * Error-severity findings for a headcount outside the range. An empty layout
 * (0 people) is not checked: there is no manpower to validate yet.
 */
export function manpowerPolicyWarnings(people: number, r: ManpowerRange | null): EngineWarning[] {
  if (r === null || people <= 0) return [];
  const status = manpowerStatus(people, r);
  if (status === "within") return [];
  return [{
    code: status === "below" ? "MANPOWER_BELOW_POLICY" : "MANPOWER_ABOVE_POLICY",
    severity: "error",
    message: `The layout needs ${people} ${people === 1 ? "person" : "people"}, ${status === "below" ? "below" : "above"} the manpower policy: ` +
      `allowed ${describeManpowerRange(r)}.`,
  }];
}
