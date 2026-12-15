// ─── Engine types ───────────────────────────────────────────────────────────
// Input shapes are ported from nidleweb-react
// `src/types/pre-production/newLineLayout.types.ts` (v3 board) so layouts can
// move between the two projects without conversion. Tech-detail fields are
// omitted because they do not take part in any calculation.
//
// Units used throughout the engine:
//   SMV / workload / load / CT ...... minutes per piece        (min/pc)
//   available / allocated minutes ... minutes per hour          (min/hr)
//   rate / output ................... pieces per hour           (pcs/hr)
//   MP / A.MAN / R.MAN .............. persons
//   *Pct ............................ percent 0–100
//   performance ..................... ratio (1 = 100 % of standard)

// ── Inputs (ported from v3) ─────────────────────────────────────────────────

export interface PartInfo {
  id?: number | null;
  partName?: string | null;
}

export interface OBOperation {
  id?: number;
  breakDownId?: number;
  seq: number;
  operation: string;
  mcType: string;
  /** Original OB standard SMV (min/pc). Never overwritten by M-SMV. */
  smv: number;
  dep: string | null;
  isTrainingRequired?: boolean;
  part?: PartInfo;
}

export interface OpRef {
  seq: number;
  /**
   * Section-level Manual SMV (min/pc). v3 stores the same value on every ref
   * of a section; 0 means "no override" (v3 convention).
   */
  manualSmv: number;
  groupId: string | null;
  /** Support pieces per hour (PCS mode only). */
  supportPcs: number;
  /** Explicit support minutes for this op (Minutes mode, used when ws.supMin is 0). */
  supportMin: number;
  part?: PartInfo | null;
}

export interface WSGroup {
  gid: string;
  seqs: number[];
  groupName?: string;
  part?: PartInfo | null;
}

export interface Workstation {
  id: string;
  no: number;
  mcType: string;
  /** Operator identity (id or name). Empty / "null" = unstaffed. */
  operator: string;
  deviceId: string;
  /** Available minutes per hour for this WS (min/hr). */
  avMin: number;
  /** Support minutes per hour reserved on this WS (Minutes mode). */
  supMin: number;
  /**
   * Explicit assigned minutes per hour, e.g. the `assignedMinutes` stored on a
   * saved NIDLE layout. Omit / null = derived as Av − support (v3 behaviour).
   * Never modified by the engine; validated by the combined minute rule.
   */
  assignMin?: number | null;
  assignOps: OpRef[];
  supportOps: OpRef[];
  groups: { assign: WSGroup[]; support: WSGroup[] };
  supportPcsTotal?: number;
  /**
   * Phase 4d-5 (schema v2, D1): v3 technical details, stored exactly as typed.
   * Documentation only: the engine and the optimizer never read it.
   */
  techDetails?: TechnicalDetails;
}

/** v3 `TechnicalDetails` keys (v3 spelling, incl. `bobinThread`); every value is text. */
export interface TechnicalDetails {
  method?: string;
  pressureFoot?: string;
  feedDog?: string;
  needlePlate?: string;
  needleSize?: string;
  needlePoint?: string;
  needleThread?: string;
  bobinThread?: string;
  directIssuePcs?: string;
  pieceFlow?: string;
  rpm?: string;
  notes?: string;
}

export type SupportMode = "minutes" | "pcs";
export type Role = "assign" | "support";

export interface WSMergeConfig {
  id?: number | null;
  /** Workstation NUMBERS (not ids) that share one operator. */
  wsIds: number[];
}

// ── Settings & performance data ─────────────────────────────────────────────

export interface LayoutSettings {
  /** Planned manpower (persons). Drives CL / R.MAN only. */
  plannedMP: number;
  /** Balance Tolerance % — band around CL (formerly "Allowance %"). */
  balanceTolerancePct: number;
  /** Target efficiency % — used for Minimum MP and Planned Output only. */
  targetEfficiencyPct: number;
  /** Target output (pcs/hr); null = not set. */
  targetOutputPerHour: number | null;
  /** Expected NPT % — applied ONLY to Predicted Output (F29). Default 0. */
  expectedNptPct: number;
  supportMode: SupportMode;
}

export type PerformanceSource = "history" | "machineSkill" | "standard";

/** Operator × operation performance from IoT (performance = SMV ÷ actual CT). */
export interface OperationPerformanceRecord {
  operatorId: string;
  seq: number;
  /** Ratio, e.g. 1.10 = 10 % faster than standard. */
  performance: number;
  sampleCount: number;
}

/** Operator × machine-type skill, expressed as a performance ratio. */
export interface MachineSkillRecord {
  operatorId: string;
  mcType: string;
  performance: number;
}

export interface PerformanceData {
  operationHistory: OperationPerformanceRecord[];
  machineSkills: MachineSkillRecord[];
}

export interface ResolvedPerformance {
  performance: number;
  source: PerformanceSource;
  /**
   * Valid IoT samples found for this operator × operation. When the source is
   * not "history" this shows how far below MIN_PERFORMANCE_SAMPLES the data was.
   */
  sampleCount: number;
  /**
   * Present only when the source value was outside MIN_PERFORMANCE…MAX_PERFORMANCE:
   * the value before clipping. `performance` is then the clipped bound.
   */
  clippedFrom?: number;
}

export interface LayoutInput {
  ob: OBOperation[];
  workstations: Workstation[];
  mergeConfigs?: WSMergeConfig[];
  settings: LayoutSettings;
  performance?: PerformanceData;
  /** Operators present today. Omit / null = availability unknown (not checked). */
  availableOperatorIds?: string[] | null;
}

// ── Warnings ────────────────────────────────────────────────────────────────

export type WarningSeverity = "error" | "warning" | "info";

export type WarningCode =
  | "EMPTY_OB"
  | "INVALID_SMV"
  | "DUPLICATE_SEQUENCE"
  | "INVALID_WORKSTATION_NUMBER"
  | "DUPLICATE_WORKSTATION_NUMBER"
  | "UNKNOWN_OPERATION_REF"
  | "DUPLICATE_OPERATION_REF"
  | "ASSIGN_AND_SUPPORT_SAME_WS"
  | "INVALID_MANUAL_SMV"
  | "INCONSISTENT_MANUAL_SMV"
  | "MANUAL_SMV_EXCEEDS_SECTION"
  | "ZERO_SECTION_SMV"
  | "INVALID_AVAILABLE_MINUTES"
  | "AVAILABLE_MINUTES_EXCEED_HOUR"
  | "INVALID_SUPPORT_VALUE"
  | "INVALID_ASSIGNED_MINUTES"
  | "SUPPORT_EXCEEDS_AVAILABLE"
  | "ASSIGNED_EXCEEDS_AVAILABLE"
  | "WORKSTATION_MINUTES_EXCEED_AVAILABLE"
  | "INVALID_ALLOCATION"
  | "SUPPORT_MINUTES_UNUSED"
  | "IDLE_ASSIGN_CAPACITY"
  | "UNASSIGNED_OPERATION"
  | "ZERO_ALLOCATION"
  | "SUPPORT_ONLY_OPERATION"
  | "UNKNOWN_MERGE_WORKSTATION"
  | "DUPLICATE_MERGE_MEMBER"
  | "MERGE_TOO_SMALL"
  | "MERGED_AV_NOT_60"
  | "MERGED_OPERATOR_MISMATCH"
  | "DUPLICATE_OPERATOR"
  | "OPERATOR_UNAVAILABLE"
  | "UNSTAFFED_POSITION"
  | "INVALID_PERFORMANCE"
  | "IOT_OUTLIER_DROPPED"
  | "PERFORMANCE_CLIPPED"
  | "EFFICIENCY_ABOVE_100"
  | "LAYOUT_MP_EXCEEDS_PLANNED"
  | "INVALID_PLANNED_MP"
  | "INVALID_TOLERANCE"
  | "INVALID_EFFICIENCY"
  | "INVALID_TARGET_OUTPUT"
  | "INVALID_NPT"
  | "UNUSED_PLANNED_MP"
  | "OVER_UCL"
  | "UNDER_LCL"
  // Phase 2 — precedence and layout constraints
  | "INVALID_DEPENDENCY"
  | "PRECEDENCE_CYCLE"
  | "PRECEDENCE_VIOLATION"
  | "MACHINE_TYPE_MISMATCH"
  | "MACHINE_INVENTORY_EXCEEDED"
  | "TRAINING_REQUIRED_UNQUALIFIED"
  | "SKILL_BELOW_THRESHOLD"
  | "MISSING_SKILL_DATA"
  | "MAX_OPERATIONS_PER_WORKSTATION"
  | "MAX_PARTS_PER_WORKSTATION"
  // Manpower policy (controlled flexibility around Planned MP)
  | "MANPOWER_BELOW_POLICY"
  | "MANPOWER_ABOVE_POLICY"
  // Operator proximity (PROVISIONAL flow-order model)
  | "MERGED_WORKSTATIONS_FAR_APART"
  | "SUPPORT_WORKSTATION_FAR_APART";

export interface EngineWarning {
  code: WarningCode;
  severity: WarningSeverity;
  message: string;
  seq?: number;
  wsNo?: number;
  operatorId?: string;
  /** Minutes above the available minutes (combined minute rule). */
  excessMinutes?: number;
  /** Machine type involved (machine / inventory / skill constraints). */
  mcType?: string;
}

// ── Combined minute rule: Assigned + Support ≤ Available ────────────────────

export type MinuteViolationReason =
  | "NO_AVAILABLE_MINUTES"
  | "INVALID_ASSIGNED_MINUTES"
  | "ASSIGNED_EXCEEDS_AVAILABLE"
  | "SUPPORT_EXCEEDS_AVAILABLE"
  | "COMBINED_EXCEEDS_AVAILABLE";

export interface MinuteCheck {
  valid: boolean;
  reasons: MinuteViolationReason[];
  /** Assigned + Support (min/hr). */
  totalMinutes: number;
  /** max(0, total − available) (min/hr). */
  excessMinutes: number;
  /** max(0, available − total) when valid (min/hr). */
  idleMinutes: number;
}

/** One workstation (or merged unit) that breaks the combined minute rule. */
export interface MinuteViolation {
  wsNo: number;
  wsId: string;
  unitId: string;
  /** Values exactly as entered / derived — never modified by the engine. */
  availableMinutes: number;
  assignedMinutes: number;
  supportMinutes: number;
  totalMinutes: number;
  excessMinutes: number;
  reasons: MinuteViolationReason[];
}

export type AssignedMinutesSource = "derived" | "explicit";

// ── Results ─────────────────────────────────────────────────────────────────

export type ControlStatus = "over" | "within" | "under";

/** One (operation, workstation, role) allocation. */
export interface AllocationEntry {
  seq: number;
  wsNo: number;
  role: Role;
  /** OB SMV, or the M-SMV-scaled value for this section (min/pc). */
  effectiveSmv: number;
  manualSmvApplied: boolean;
  /** Minutes per hour this WS gives to this op (min/hr). */
  allocatedMinutes: number;
  /** allocatedMinutes ÷ effectiveSmv (pcs/hr). */
  rate: number;
  performance: ResolvedPerformance;
  /** rate × performance (pcs/hr). */
  predictedRate: number;
}

export interface OperationMetrics {
  seq: number;
  operation: string;
  mcType: string;
  /** Valid OB SMV, null when invalid. */
  smv: number | null;
  assignedWsNos: number[];
  supportWsNos: number[];
  assignedMinutes: number;
  supportMinutes: number;
  allocatedMinutes: number;
  /** F11 — pcs/hr, null when the op receives no minutes. */
  rate: number | null;
  /** F12 — min/pc. */
  workload: number | null;
  /** Effective work content per piece = Σ allocated ÷ rate (falls back to OB SMV). */
  effectiveWorkContent: number | null;
  /** False when any of its allocations sits on a WS that breaks the minute rule. */
  allocationValid: boolean;
  /** F13 — null when the allocation is invalid. */
  aMan: number | null;
  /** F14 */
  rMan: number | null;
  /** F15 */
  manpowerGap: number | null;
  /** F28 */
  predictedRate: number | null;
  predictedWorkload: number | null;
  controlStatus: ControlStatus | null;
}

export interface WorkstationMetrics {
  id: string;
  no: number;
  mcType: string;
  operator: string | null;
  unitId: string;
  avMin: number;
  /** F7 */
  supportBudget: number;
  /** F8 — minutes available to the assign section (explicit or derived). */
  assignCapacity: number;
  /** Assigned minutes as entered (explicit) or derived (Av − support). */
  assignedMinutes: number;
  assignedMinutesSource: AssignedMinutesSource;
  /** Combined minute rule result for this WS. */
  minuteCheck: MinuteCheck;
  assignManualSmv: number | null;
  supportManualSmv: number | null;
  entries: AllocationEntry[];
  /** F18 */
  load: number | null;
  predictedLoad: number | null;
  controlStatus: ControlStatus | null;
}

export interface UnitMetrics {
  id: string;
  kind: "standalone" | "merged";
  wsNos: number[];
  operator: string | null;
  /** Σ member available minutes (min/hr). */
  availableMinutes: number;
  /** availableMinutes ÷ 60 (persons). */
  positions: number;
  /** Has at least one allocated operation. */
  active: boolean;
  /** Every member passes the combined minute rule (merged: Σ totals ≤ Σ Av too). */
  minuteValid: boolean;
  /** F18 (standalone) / F19 (merged). */
  load: number | null;
  predictedLoad: number | null;
  controlStatus: ControlStatus | null;
}

export interface LayoutKpis {
  /** F1 — standard OB Style SMV. */
  styleSmv: number;
  /** Effective work content Σ (M-SMV aware) — basis of F21/F23/F24. */
  effectiveStyleSmv: number;
  plannedMP: number | null;
  /** F16 — Σ positions (Av ÷ 60) of active units; may be fractional. Used by F21 / F26. */
  layoutMP: number;
  /**
   * Headcount: every active unit counts as whole people, ⌈positions⌉ and at
   * least 1 (a merged group is one person). A WS with Av 30 is 0.5 position
   * but still 1 person.
   */
  layoutPeople: number;
  /** F17 */
  distinctOperators: number;
  unstaffedPositions: number;
  /** F3 */
  pitchTime: number | null;
  /** F4 */
  taktTime: number | null;
  /** F5 */
  minimumMP: number | null;
  /** F6 */
  ucl: number | null;
  lcl: number | null;
  /** F20 */
  bottleneckWorkload: number | null;
  bottleneckSeqs: number[];
  /** F21 */
  potentialOutput: number | null;
  /** F22 */
  standardPaceOutput: number | null;
  /** F23 */
  balancingLoss: number | null;
  balancingLossPct: number | null;
  /** F24 */
  balanceEfficiencyPct: number | null;
  /** F25 */
  plannedOutput: number | null;
  /** F26 at planned output. */
  plannedLineEfficiencyPct: number | null;
  /** F28 bottleneck. */
  predictedBottleneckWorkload: number | null;
  /** F29 */
  predictedOutput: number | null;
  /** F26 at predicted output. */
  predictedLineEfficiencyPct: number | null;
  /** null when any operation's allocation is invalid. */
  totalAMan: number | null;
  totalRMan: number | null;
  assignedOperationCount: number;
  unassignedOperationCount: number;
  /** Operations excluded because a WS they use breaks the minute rule. */
  invalidAllocationCount: number;
}

export interface LayoutMetrics {
  operations: OperationMetrics[];
  workstations: WorkstationMetrics[];
  units: UnitMetrics[];
  kpis: LayoutKpis;
  /** Structured list of every combined-minute-rule violation. */
  minuteViolations: MinuteViolation[];
  warnings: EngineWarning[];
}
