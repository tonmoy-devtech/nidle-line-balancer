// ─── Optimizer types (Phase 3) ──────────────────────────────────────────────
import type {
  LayoutInput,
  LayoutSettings,
  MachineSkillRecord,
  OBOperation,
  OperationPerformanceRecord,
} from "./lineBalancing.types.ts";
import type { LayoutEvaluation } from "../../utils/line-balancing/layoutEvaluation.ts";

export type OptimizationObjective = "maxOutput" | "minManpower" | "bestSkillFit";

/**
 * The six Phase 2 assumptions plus Phase 3 tuning — ALL PROVISIONAL until the
 * business confirms them. Defaults are listed in `DEFAULT_PROVISIONAL_RULES`.
 */
export interface ProvisionalRules {
  /** Assumption 1: part names forming the assembly chain (precedence inference). */
  assemblyPartNames: string[];
  /** Assumption 4: TR operations may only go to trained operators. */
  enforceTraining: boolean;
  /** Assumption 5: minimum operator machine-type performance on machine stations. */
  minSkillPerformance: number;
  /** Assumption 6: max distinct operations per workstation (assigned + support). */
  maxOperationsPerWorkstation: number;
  /** Assumption 6: max distinct parts per workstation. */
  maxPartsPerWorkstation: number;
  /** Phase 3: Best Skill Fit may lose at most this share of Max Output's predicted output (0.05 = 5 %). */
  bestFitAllowedOutputLoss: number;
  /**
   * Assumption 5 (engine 1.1.0): an operator with NO skill record for a station's
   * machine — false (default) = not allowed, true = allowed. One rule for manual
   * layouts and AI Suggest. Optional so documents stored before schema v3 stay valid.
   */
  allowMissingSkill?: boolean;
  /**
   * Manpower policy: a layout's headcount (Layout MP people) may differ from
   * Planned MP by at most this share (0.05 = 5 %), giving the integer range
   * ⌈P × (1 − t)⌉ … ⌊P × (1 + t)⌋ (see manpowerPolicy.ts). Optional so documents
   * stored before the rule stay valid; a stored layout without it is not
   * checked against the policy.
   */
  manpowerTolerance?: number;
  /**
   * PROVISIONAL operator proximity (approved 2026-12-15, provisional flow-order
   * model): in a merged group, two neighbouring members (by line position) may
   * be at most this many positions apart. Line position = rank of the WS number
   * (WS numbers are assumed to follow the line). 1 = direct neighbours only.
   * Not real floor data: a two-sided or U-shaped line is not modelled.
   * AI Suggest never proposes a violation; on the board it is a warning.
   * Optional so documents stored before the rule stay valid (not checked).
   */
  mergedWorkstationMaxGap?: number;
}

export interface OptimizerOperator {
  id: string;
  name: string;
  present: boolean;
  trainedOperations: string[];
}

export interface OptimizerInput {
  ob: OBOperation[];
  operators: OptimizerOperator[];
  machineSkills: MachineSkillRecord[];
  /** Operator × operation IoT history keyed by this style's seq. */
  operationHistory: OperationPerformanceRecord[];
  /** Machines available on the line per machine type. */
  machineInventory: Record<string, number>;
  /** Master-data helper machine types (in addition to FREE_TYPES). */
  helperMachineTypes: string[];
  /** plannedMP = reference manpower; every objective stays within its manpower policy range. targetOutputPerHour drives Min Manpower. */
  settings: LayoutSettings;
  rules?: Partial<ProvisionalRules>;
  /** Cap on engine evaluations per Maximum Output run (default DEFAULT_MAX_EVALUATIONS). */
  maxEvaluations?: number;
  /**
   * Support workstations (a station giving support minutes to another
   * operation of the same machine type, as on the v3 board). Default true.
   * false = AI Suggest never proposes support — used to compare layouts with
   * and without support on the same input; not a business rule, not stored.
   */
  useSupport?: boolean;
}

// ── Station plan ────────────────────────────────────────────────────────────

export interface PlanTask {
  seq: number;
  /** 1 = whole operation; 1/k for each of k parallel stations of a split op. */
  share: number;
}

export interface PlanStation {
  /** Machine of the station, or null when it holds only helper / free operations. */
  machine: string | null;
  tasks: PlanTask[];
  /** Standard load Σ share × SMV (min/pc). */
  load: number;
  split: { seq: number; index: number; count: number } | null;
  /** Support minutes this station gives to another operation (minutes mode). */
  support: { seq: number; minutes: number } | null;
}

export interface StationPlan {
  /** Target cycle the plan was built for (min/pc). */
  cycle: number;
  /** Stations in flow order; WS number = index + 1. */
  stations: PlanStation[];
  /** Operator units: groups of station indexes worked by one operator. */
  units: number[][];
}

export type DecisionKind = "opened" | "joined" | "split" | "merged" | "support" | "shift" | "extraSplit";

export interface BuildDecision {
  kind: DecisionKind;
  seq?: number;
  stationIndex?: number;
  rpw?: number;
  rank?: number;
  candidates?: number;
  loadAfter?: number;
  cycle?: number;
  detail?: string;
}

// ── Results ─────────────────────────────────────────────────────────────────

export type ExplanationScope = "layout" | "workstation" | "operator" | "diagnosis";

export interface Explanation {
  scope: ExplanationScope;
  wsNo?: number;
  seq?: number;
  operatorId?: string;
  text: string;
  /** False when the statement has no number computed by the engine or the plan. */
  quantified: boolean;
}

export interface OptimalityNote {
  method: string;
  /**
   * Max Output: predicted output reached `outputUpperBound`.
   * Min Manpower: operators used equal `manpowerLowerBound`.
   */
  provenOptimal: boolean;
  /** Max Output only: no layout with these operators can give more PREDICTED output (pcs/hr). */
  outputUpperBound: number | null;
  /** Min Manpower only: no layout with fewer operators can reach the target's predicted output (operators). */
  manpowerLowerBound: number | null;
  note: string;
  /**
   * One short sentence for the AI Suggest card (same engine numbers as `note`);
   * `method` and `note` stay the full record. Absent when there is no layout.
   */
  summary?: string;
}

export interface SkillFitSummary {
  /** Smallest (machine skill − minimum) over machine stations; null when none. */
  minSkillMargin: number | null;
  averagePerformance: number | null;
  /** Share of allocations whose performance comes from ≥ 30-sample history (0–1). */
  historyBackedShare: number | null;
}

export interface LayoutAlternative {
  objective: OptimizationObjective;
  label: string;
  /**
   * ok = a feasible layout; infeasible = tried, no feasible layout;
   * notRun = not attempted because a required input is missing (Minimum
   * Manpower without a target output).
   */
  status: "ok" | "infeasible" | "notRun";
  reason: string | null;
  plan: StationPlan | null;
  /** unit index → operator id */
  assignment: string[] | null;
  layout: LayoutInput | null;
  evaluation: LayoutEvaluation | null;
  optimality: OptimalityNote;
  skillFit: SkillFitSummary | null;
  /** Provisional Phase 3 KPI (see docs/phase-3). */
  machineUtilizationPct: number | null;
  explanations: Explanation[];
  /** Construction, merge and local-search decisions (feed the explanations). */
  decisions: BuildDecision[];
  stats: { evaluations: number; movesAccepted: number };
}
