// Optimizer tuning constants (not business formulas).
export { FREE_TYPES } from "../lineBalancingConstants.ts";

/** Available minutes of a standalone generated workstation (one operator hour). */
export const DEFAULT_AV_FOR_PLAN = 60;

/**
 * Default cap on engine evaluations in one Maximum Output run. Raised from 400
 * (2026-12-15) because 2–3 constructions are now improved; the original
 * construction keeps LEGACY_BUDGET_SHARE of it (= the former 400).
 */
export const DEFAULT_MAX_EVALUATIONS = 1000;

/** Share of the budget for the original construction and its phase-1 search (0.4 × 1000 = the former 400). */
export const LEGACY_BUDGET_SHARE = 0.4;

/** Phase 2 (extended moves) runs on this many of the best phase-1 results. */
export const PHASE2_STARTS = 3;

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
export const MIN_MANPOWER_STEP_EVALUATIONS = 375; // 0.4 × 375 = the former 150 for the original construction

/** Floating-point tolerance when comparing predicted output with a target (pcs/hr). */
export const TARGET_TOLERANCE = 1e-9;

/**
 * Max Output reclaim moves (unsplit / join neighbours / absorb): how many of
 * the lightest candidates of each kind are scored by the engine per round.
 */
export const RECLAIM_CANDIDATES = 6;
