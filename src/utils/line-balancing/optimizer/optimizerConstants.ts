// Optimizer tuning constants (not business formulas).
export { FREE_TYPES } from "../lineBalancingConstants.ts";

/** Available minutes of a standalone generated workstation (one operator hour). */
export const DEFAULT_AV_FOR_PLAN = 60;

/** Default cap on engine evaluations in one local-search run. */
export const DEFAULT_MAX_EVALUATIONS = 400;

/** Binary-search iterations for the target cycle (precision ≈ range ÷ 2^40). */
export const CYCLE_SEARCH_ITERATIONS = 40;

/** Support minutes are planned in steps of 0.1 min (a planning choice, not engine rounding). */
export const SUPPORT_MINUTE_STEP = 0.1;

/** A move must improve its objective by more than this to be accepted. */
export const IMPROVEMENT_EPSILON = 1e-9;

/** Multi-start: extra target cycles tried above the searched one (C × (1 + step × i)). */
export const MULTI_START_STEPS = 6;
export const MULTI_START_STEP = 0.03;

/**
 * Max Output local search: re-pairings tried per merged bottleneck unit (the
 * lightest staffable pairs; each costs one engine evaluation).
 */
export const REMERGE_CANDIDATES = 4;

/**
 * Max Output regrouping: safety cap on hill-climb rounds (each round must
 * strictly lower the predicted bottleneck, so it normally stops far earlier).
 */
export const REGROUP_MAX_ROUNDS = 50;

/** Min Manpower: evaluation budget of each Max-Output run inside the N = LB, LB+1, … loop. */
export const MIN_MANPOWER_STEP_EVALUATIONS = 150;

/** Floating-point tolerance when comparing predicted output with a target (pcs/hr). */
export const TARGET_TOLERANCE = 1e-9;
