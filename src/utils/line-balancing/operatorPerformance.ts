// ─── Operator performance (F27) ─────────────────────────────────────────────
// performance = SMV ÷ actual CT (ratio; 1.10 = 10 % faster than standard).
// Same definition as NIDLE IoT (`performance = SMV × 100 / CT`), expressed as a
// ratio. Operators may be faster than standard, but (PROVISIONAL, engine 1.1.0):
//   • an IoT history record outside IOT_OUTLIER_MIN/MAX_PERFORMANCE is a
//     measurement error and is dropped before averaging;
//   • the resolved value is clipped to MIN_PERFORMANCE…MAX_PERFORMANCE, and the
//     original value is kept in `clippedFrom` so the clip is always visible.
//
// Approved fallback chain (rule Q3):
//   1. operator × operation history with ≥ MIN_PERFORMANCE_SAMPLES valid samples
//   2. operator × machine-type skill (treated as SMV/CT — documented assumption)
//   3. standard performance (1.0)

import {
  IOT_OUTLIER_MAX_PERFORMANCE,
  IOT_OUTLIER_MIN_PERFORMANCE,
  MAX_PERFORMANCE,
  MIN_PERFORMANCE,
  MIN_PERFORMANCE_SAMPLES,
  STANDARD_PERFORMANCE,
} from "./lineBalancingConstants.ts";
import type { PerformanceData, ResolvedPerformance } from "../../types/pre-production/lineBalancing.types.ts";
import {
  nonNegativeOrNull,
  normalizeMcType,
  normalizeOperator,
  positiveOrNull,
  type WarningCollector,
} from "./lineBalancingValidation.ts";

export interface PerformanceLookup {
  /** key operator|seq → aggregated history. */
  history: ReadonlyMap<string, { weightedSum: number; samples: number }>;
  /** key operator|MCTYPE → performance ratio. */
  skills: ReadonlyMap<string, number>;
}

const historyKey = (operatorId: string, seq: number): string => `${operatorId}\u0000${seq}`;
const skillKey = (operatorId: string, mcType: string): string => `${operatorId}\u0000${normalizeMcType(mcType)}`;

/**
 * Validates raw performance data once and builds lookup maps.
 * Several history records for the same operator × operation are combined as a
 * sample-weighted mean (documented assumption). For duplicate skill records
 * the first valid one is used.
 */
export function buildPerformanceLookup(
  data: PerformanceData | undefined,
  warnings: WarningCollector,
): PerformanceLookup {
  const history = new Map<string, { weightedSum: number; samples: number }>();
  const skills = new Map<string, number>();
  if (!data) return { history, skills };

  for (const rec of data.operationHistory ?? []) {
    const operator = normalizeOperator(rec.operatorId);
    const perf = positiveOrNull(rec.performance);
    // Audit fix P3: a sample count is a count of IoT cycles — it must be a
    // whole number. Fractional / negative / non-finite counts are invalid data.
    const rawSamples = nonNegativeOrNull(rec.sampleCount);
    const samples = rawSamples !== null && Number.isInteger(rawSamples) ? rawSamples : null;
    if (operator === null || perf === null || samples === null) {
      warnings.add("INVALID_PERFORMANCE", "warning",
        `Performance history for operator "${String(rec.operatorId)}" on seq ${rec.seq} is invalid and is ignored.`,
        { seq: rec.seq });
      continue;
    }
    if (samples === 0) continue;
    if (perf < IOT_OUTLIER_MIN_PERFORMANCE || perf > IOT_OUTLIER_MAX_PERFORMANCE) {
      warnings.add("IOT_OUTLIER_DROPPED", "warning",
        `IoT history for operator "${operator}" on seq ${rec.seq} has performance ${perf} (${samples} samples), ` +
        `outside the plausible ${IOT_OUTLIER_MIN_PERFORMANCE}–${IOT_OUTLIER_MAX_PERFORMANCE}. It is treated as a measurement error and ignored.`,
        { seq: rec.seq, operatorId: operator });
      continue;
    }
    const key = historyKey(operator, rec.seq);
    const agg = history.get(key) ?? { weightedSum: 0, samples: 0 };
    agg.weightedSum += perf * samples;
    agg.samples += samples;
    history.set(key, agg);
  }

  for (const rec of data.machineSkills ?? []) {
    const operator = normalizeOperator(rec.operatorId);
    const perf = positiveOrNull(rec.performance);
    if (operator === null || perf === null || normalizeMcType(rec.mcType) === "") {
      warnings.add("INVALID_PERFORMANCE", "warning",
        `Machine skill for operator "${String(rec.operatorId)}" on "${String(rec.mcType)}" is invalid and is ignored.`);
      continue;
    }
    const key = skillKey(operator, rec.mcType);
    if (!skills.has(key)) skills.set(key, perf);
  }

  return { history, skills };
}

/** Clips a performance ratio into MIN_PERFORMANCE…MAX_PERFORMANCE; `clippedFrom` only when it changed. */
export function clipPerformance(resolved: ResolvedPerformance): ResolvedPerformance {
  const p = resolved.performance;
  if (p >= MIN_PERFORMANCE && p <= MAX_PERFORMANCE) return resolved;
  return { ...resolved, performance: p < MIN_PERFORMANCE ? MIN_PERFORMANCE : MAX_PERFORMANCE, clippedFrom: p };
}

/** F27 — resolves the performance used for one operator on one operation (clipped to the plausible band). */
export function resolvePerformance(
  lookup: PerformanceLookup,
  operatorId: string | null,
  seq: number,
  operationMcType: string,
): ResolvedPerformance {
  if (operatorId !== null) {
    const hist = lookup.history.get(historyKey(operatorId, seq));
    if (hist && hist.samples >= MIN_PERFORMANCE_SAMPLES) {
      return clipPerformance({ performance: hist.weightedSum / hist.samples, source: "history", sampleCount: hist.samples });
    }
    const skill = lookup.skills.get(skillKey(operatorId, operationMcType));
    if (skill !== undefined) {
      return clipPerformance({ performance: skill, source: "machineSkill", sampleCount: hist?.samples ?? 0 });
    }
    return { performance: STANDARD_PERFORMANCE, source: "standard", sampleCount: hist?.samples ?? 0 };
  }
  return { performance: STANDARD_PERFORMANCE, source: "standard", sampleCount: 0 };
}
