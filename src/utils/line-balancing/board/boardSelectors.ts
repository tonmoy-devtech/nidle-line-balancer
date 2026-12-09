// ─── Board view models (Phase 4d) ───────────────────────────────────────────
// Everything the board shows, READ from the document and its engine
// evaluation. Lookups and grouping only: no arithmetic, no formula.
import type { LayoutEvaluation } from "../layoutEvaluation.ts";
import { BALANCE_NOTE_CODES, EPSILON } from "../lineBalancingConstants.ts";
import type {
  EngineWarning,
  MinuteViolation,
  OBOperation,
  OperationMetrics,
  PerformanceSource,
  UnitMetrics,
  Workstation,
  WorkstationMetrics,
} from "../../../types/pre-production/lineBalancing.types.ts";
import type { LayoutDocument, SectionKind } from "../../../types/pre-production/lineBalancingUi.types.ts";

export interface ChipView {
  seq: number;
  operation: string;
  role: SectionKind;
  /** Engine: OB or M-SMV-scaled SMV for this section. */
  effectiveSmv: number | null;
  /** Engine: minutes per hour this WS gives to the op. */
  allocatedMinutes: number | null;
  /** Other WS numbers this op is assigned to (a split). */
  splitWith: number[];
  groupLabel: string | null;
  performanceSource: PerformanceSource | null;
  sampleCount: number | null;
  /** Typed support values (shown as entered). */
  supportMin: number;
  supportPcs: number;
}

export interface WorkstationView {
  ws: Workstation;
  metrics: WorkstationMetrics | null;
  unit: UnitMetrics | null;
  /** Engine errors that name this WS (metrics + constraints). */
  errors: EngineWarning[];
  /** Engine warnings / info that name this WS. */
  notices: EngineWarning[];
  assigned: ChipView[];
  support: ChipView[];
  /** Sections whose Manual SMV awaits confirmation (D9). */
  reviews: SectionKind[];
  empty: boolean;
}

const allWarnings = (e: LayoutEvaluation): EngineWarning[] => [...e.metrics.warnings, ...e.constraints.warnings];

function groupLabelOf(ws: Workstation, role: SectionKind, seq: number): string | null {
  const g = ws.groups[role].find((x) => x.seqs.includes(seq));
  if (!g) return null;
  const part = g.part?.partName ? ` · ${g.part.partName}` : "";
  return `${g.groupName ?? g.gid}${part}`;
}

export function workstationViews(doc: Pick<LayoutDocument, "layout" | "manualSmvReviews">, evaluation: LayoutEvaluation): WorkstationView[] {
  const { layout } = doc;
  const opName = new Map(layout.ob.map((o) => [o.seq, o.operation]));
  const wsMetrics = new Map(evaluation.metrics.workstations.map((m) => [m.id, m]));
  const opMetrics = new Map(evaluation.metrics.operations.map((m) => [m.seq, m]));
  const warnings = allWarnings(evaluation);
  return [...layout.workstations]
    .sort((a, b) => a.no - b.no)
    .map((ws) => {
      const metrics = wsMetrics.get(ws.id) ?? null;
      const unit = evaluation.metrics.units.find((u) => u.wsNos.includes(ws.no)) ?? null;
      const chips = (role: SectionKind): ChipView[] =>
        (role === "assign" ? ws.assignOps : ws.supportOps).map((ref) => {
          const entry = metrics?.entries.find((e) => e.seq === ref.seq && e.role === role) ?? null;
          const om = opMetrics.get(ref.seq);
          return {
            seq: ref.seq,
            operation: opName.get(ref.seq) ?? `seq ${ref.seq}`,
            role,
            effectiveSmv: entry?.effectiveSmv ?? null,
            allocatedMinutes: entry?.allocatedMinutes ?? null,
            splitWith: role === "assign" ? (om?.assignedWsNos ?? []).filter((n) => n !== ws.no) : [],
            groupLabel: groupLabelOf(ws, role, ref.seq),
            performanceSource: entry?.performance.source ?? null,
            sampleCount: entry?.performance.sampleCount ?? null,
            supportMin: ref.supportMin,
            supportPcs: ref.supportPcs,
          };
        });
      const mine = warnings.filter((w) => w.wsNo === ws.no);
      return {
        ws,
        metrics,
        unit,
        errors: mine.filter((w) => w.severity === "error"),
        notices: mine.filter((w) => w.severity !== "error"),
        assigned: chips("assign"),
        support: chips("support"),
        reviews: doc.manualSmvReviews.filter((r) => r.wsId === ws.id).map((r) => r.section),
        empty: ws.assignOps.length === 0 && ws.supportOps.length === 0,
      };
    });
}

/** Display blocks in WS order: a standalone WS, or one frame per merged unit. */
export type BoardBlock = { kind: "single"; view: WorkstationView } | { kind: "merged"; unit: UnitMetrics; views: WorkstationView[] };

export function boardBlocks(views: readonly WorkstationView[]): BoardBlock[] {
  const blocks: BoardBlock[] = [];
  const seenUnits = new Set<string>();
  for (const v of views) {
    if (v.unit?.kind === "merged") {
      if (seenUnits.has(v.unit.id)) continue;
      seenUnits.add(v.unit.id);
      const unit = v.unit;
      blocks.push({ kind: "merged", unit, views: views.filter((x) => x.unit?.id === unit.id) });
    } else {
      blocks.push({ kind: "single", view: v });
    }
  }
  return blocks;
}

export interface OperationView {
  op: OBOperation;
  metrics: OperationMetrics | null;
  assignedWsNos: number[];
  supportWsNos: number[];
  errors: EngineWarning[];
}

export function operationViews(doc: Pick<LayoutDocument, "layout">, evaluation: LayoutEvaluation): OperationView[] {
  const byNo = new Map(doc.layout.workstations.map((w) => [w.no, w]));
  const opMetrics = new Map(evaluation.metrics.operations.map((m) => [m.seq, m]));
  const warnings = allWarnings(evaluation).filter((w) => w.severity === "error" && w.seq !== undefined);
  return [...doc.layout.ob]
    .sort((a, b) => a.seq - b.seq)
    .map((op) => {
      const wsNos = (role: "assign" | "support") =>
        [...byNo.values()].filter((w) => (role === "assign" ? w.assignOps : w.supportOps).some((r) => r.seq === op.seq)).map((w) => w.no).sort((a, b) => a - b);
      return { op, metrics: opMetrics.get(op.seq) ?? null, assignedWsNos: wsNos("assign"), supportWsNos: wsNos("support"), errors: warnings.filter((w) => w.seq === op.seq) };
    });
}

/**
 * Operations at the PREDICTED bottleneck (the engine's predicted workloads
 * equal to its predicted bottleneck, same tolerance as the engine's standard
 * bottleneckSeqs). A selection of engine values; nothing is calculated.
 */
export function predictedBottleneckSeqs(evaluation: LayoutEvaluation): number[] {
  const b = evaluation.metrics.kpis.predictedBottleneckWorkload;
  if (b === null) return [];
  return evaluation.metrics.operations
    .filter((o) => o.predictedWorkload !== null && Math.abs(o.predictedWorkload - b) <= EPSILON)
    .map((o) => o.seq);
}

/** Why the line-level output KPIs are null, in the engine's own terms (approved invalid-WS behaviour). */
export function outputNullReason(evaluation: LayoutEvaluation): string | null {
  const k = evaluation.metrics.kpis;
  if (k.bottleneckWorkload !== null) return null;
  const reasons: string[] = [];
  if (k.unassignedOperationCount > 0) reasons.push(`${k.unassignedOperationCount} operation${k.unassignedOperationCount === 1 ? " is" : "s are"} unassigned`);
  const violated = [...new Set(evaluation.metrics.minuteViolations.map((v) => v.wsNo))].sort((a, b) => a - b);
  if (violated.length > 0) reasons.push(`the minute rule fails on WS${violated.join(", WS")}`);
  if (reasons.length === 0 && k.invalidAllocationCount > 0) reasons.push(`${k.invalidAllocationCount} operation allocations are invalid`);
  return reasons.length > 0 ? `Not computed: ${reasons.join("; ")}.` : "Not computed by the engine for this layout.";
}

export interface IssueGroups {
  minuteViolations: MinuteViolation[];
  constraintErrors: EngineWarning[];
  metricErrors: EngineWarning[];
  /** Warnings that need attention (balance notes excluded). */
  warnings: EngineWarning[];
  info: EngineWarning[];
  /** Over UCL / under LCL per operation (BALANCE_NOTE_CODES), listed separately. */
  balanceNotes: EngineWarning[];
  errorCount: number;
}

export function issueGroups(evaluation: LayoutEvaluation): IssueGroups {
  const metricErrors = evaluation.metrics.warnings.filter((w) => w.severity === "error");
  const constraintErrors = evaluation.constraints.warnings.filter((w) => w.severity === "error");
  const rest = allWarnings(evaluation).filter((w) => w.severity !== "error");
  const balanceNotes = rest.filter((w) => BALANCE_NOTE_CODES.has(w.code));
  const other = rest.filter((w) => !BALANCE_NOTE_CODES.has(w.code));
  return {
    minuteViolations: evaluation.metrics.minuteViolations,
    constraintErrors,
    metricErrors,
    warnings: other.filter((w) => w.severity === "warning"),
    info: other.filter((w) => w.severity === "info"),
    balanceNotes,
    errorCount: metricErrors.length + constraintErrors.length,
  };
}
