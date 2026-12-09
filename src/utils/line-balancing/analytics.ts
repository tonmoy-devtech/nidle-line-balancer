// ─── Layout analytics (Phase 4e) ─────────────────────────────────────────────
// Pure view models for the analytics page: chart bars from the engine's
// workload / load values (never SMV), the operator × machine skill matrix from
// the layout's snapshot, and settings what-if deltas from two engine runs.
// Bar widths are display scaling only; every value shown is an engine value.
import { applyEdit } from "./layoutEdits.ts";
import { evaluateDocument } from "./evaluationContext.ts";
import type { LayoutEvaluation } from "./layoutEvaluation.ts";
import type { KpiKey } from "./kpiFormat.ts";
import type { ControlStatus, LayoutSettings } from "../../types/pre-production/lineBalancing.types.ts";
import type { LayoutDocument } from "../../types/pre-production/lineBalancingUi.types.ts";
import type { OptimizerInput } from "../../types/pre-production/lineBalancingOptimizer.types.ts";
import { applyInputChanges, type WhatIfChange } from "./optimizer/whatIf.ts";
import { optimizerInputFromDocument } from "./board/savedSuggest.ts";

export interface Bar {
  key: string;
  label: string;
  value: number | null;
  predicted: number | null;
  status: ControlStatus | null;
  /** Operator unit chart only: the operator's display name (null = no operator). */
  operator?: string | null;
  /** Width of the bar, 0–100 % of the chart scale. */
  pct: number;
}

export interface BarChartModel {
  bars: Bar[];
  /** CL / UCL / LCL positions on the same scale (null when the engine has none). */
  lines: { key: "cl" | "ucl" | "lcl"; value: number; pct: number }[];
}

const pctOf = (value: number | null, max: number) => (value === null || max <= 0 ? 0 : (value / max) * 100);

function chart(rows: Omit<Bar, "pct">[], evaluation: LayoutEvaluation): BarChartModel {
  const k = evaluation.metrics.kpis;
  const limits = ([["cl", k.pitchTime], ["ucl", k.ucl], ["lcl", k.lcl]] as const).filter((l): l is readonly ["cl" | "ucl" | "lcl", number] => l[1] !== null);
  const max = Math.max(0, ...rows.flatMap((r) => [r.value ?? 0, r.predicted ?? 0]), ...limits.map((l) => l[1])) * 1.05;
  return {
    bars: rows.map((r) => ({ ...r, pct: pctOf(r.value, max) })),
    lines: limits.map(([key, value]) => ({ key, value, pct: pctOf(value, max) })),
  };
}

/** Operation workload (F12) per operation, with the control limits. */
export function operationWorkloadChart(evaluation: LayoutEvaluation): BarChartModel {
  return chart(
    evaluation.metrics.operations.map((o) => ({ key: `op-${o.seq}`, label: `${o.seq} ${o.operation}`, value: o.workload, predicted: o.predictedWorkload, status: o.controlStatus })),
    evaluation,
  );
}

/**
 * Load per operator unit (standalone WS, or a merged group's F19 load), with
 * the operator's name looked up from the layout's operator snapshot (the id
 * itself when the snapshot has no name for it).
 */
export function unitLoadChart(evaluation: LayoutEvaluation, operatorNames: ReadonlyMap<string, string> = new Map()): BarChartModel {
  const nameOf = (id: string | null) => {
    const trimmed = id?.trim() ?? "";
    return trimmed === "" || trimmed === "null" ? null : operatorNames.get(trimmed) ?? trimmed;
  };
  return chart(
    evaluation.metrics.units
      .filter((u) => u.active)
      .map((u) => ({ key: u.id, label: u.wsNos.map((n) => `WS${n}`).join(" + "), operator: nameOf(u.operator), value: u.load, predicted: u.predictedLoad, status: u.controlStatus })),
    evaluation,
  );
}

export interface SkillMatrix {
  operators: { id: string; name: string; wsNos: number[] }[];
  machines: string[];
  /** performance by `${operatorId}|${mcType}`; missing = no skill record. */
  cells: Record<string, number>;
  /** Machines each operator works on in this layout. */
  uses: Record<string, string[]>;
  minSkill: number;
}

/** Operators of this layout × machine types of this layout, from the stored skill records. */
export function skillMatrix(doc: Pick<LayoutDocument, "layout" | "context" | "rules">): SkillMatrix {
  const ops = new Map<string, { wsNos: number[]; machines: Set<string> }>();
  for (const ws of doc.layout.workstations) {
    const id = ws.operator.trim();
    if (!id || id === "null") continue;
    const entry = ops.get(id) ?? { wsNos: [], machines: new Set<string>() };
    entry.wsNos.push(ws.no);
    if (ws.mcType) entry.machines.add(ws.mcType);
    ops.set(id, entry);
  }
  const machines = [...new Set(doc.layout.workstations.map((w) => w.mcType).filter((m) => m))].sort();
  const cells: Record<string, number> = {};
  for (const s of doc.layout.performance?.machineSkills ?? []) {
    if (ops.has(s.operatorId) && machines.includes(s.mcType)) cells[`${s.operatorId}|${s.mcType}`] = s.performance;
  }
  const names = new Map(doc.context.operators.map((o) => [o.id, o.name]));
  const operators = [...ops.entries()].map(([id, e]) => ({ id, name: names.get(id) ?? id, wsNos: e.wsNos.sort((a, b) => a - b) })).sort((a, b) => (a.wsNos[0] ?? 0) - (b.wsNos[0] ?? 0));
  return { operators, machines, cells, uses: Object.fromEntries([...ops.entries()].map(([id, e]) => [id, [...e.machines]])), minSkill: doc.rules.minSkillPerformance };
}

/** Heat-map band of one skill value: below the rule's minimum, below standard (1.0), or at / above it. */
export function skillBand(value: number | undefined, minSkill: number): "none" | "low" | "below" | "ok" {
  if (value === undefined) return "none";
  if (value < minSkill) return "low";
  return value < 1 ? "below" : "ok";
}

/** KPIs shown in the what-if comparison. */
export const WHAT_IF_KPIS: readonly { key: KpiKey; pick: (e: LayoutEvaluation) => number | null }[] = [
  { key: "pitchTime", pick: (e) => e.metrics.kpis.pitchTime },
  { key: "ucl", pick: (e) => e.metrics.kpis.ucl },
  { key: "lcl", pick: (e) => e.metrics.kpis.lcl },
  { key: "taktTime", pick: (e) => e.metrics.kpis.taktTime },
  { key: "minimumMP", pick: (e) => e.metrics.kpis.minimumMP },
  { key: "plannedOutput", pick: (e) => e.metrics.kpis.plannedOutput },
  { key: "predictedOutput", pick: (e) => e.metrics.kpis.predictedOutput },
  { key: "plannedLineEfficiencyPct", pick: (e) => e.metrics.kpis.plannedLineEfficiencyPct },
  { key: "predictedLineEfficiencyPct", pick: (e) => e.metrics.kpis.predictedLineEfficiencyPct },
];

export interface WhatIfRow { key: KpiKey; before: number | null; after: number | null; delta: number | null }

export type SettingsWhatIf =
  | { ok: true; rows: WhatIfRow[]; after: LayoutEvaluation; feasibleBefore: boolean; feasibleAfter: boolean; warningsAfter: number }
  | { ok: false; reason: string };

/** Trial of a settings change: the same layout evaluated by the engine with the new settings. Nothing is changed. */
export function settingsWhatIf(doc: Pick<LayoutDocument, "layout" | "rules" | "context">, before: LayoutEvaluation, patch: Partial<LayoutSettings>): SettingsWhatIf {
  const r = applyEdit(doc.layout, { kind: "updateSettings", patch });
  if (!r.ok) return { ok: false, reason: r.reason };
  const after = evaluateDocument({ ...doc, layout: r.layout });
  const rows = WHAT_IF_KPIS.map(({ key, pick }) => {
    const b = pick(before);
    const a = pick(after);
    return { key, before: b, after: a, delta: a === null || b === null ? null : a - b };
  });
  return {
    ok: true,
    rows,
    after,
    feasibleBefore: before.feasible,
    feasibleAfter: after.feasible,
    warningsAfter: after.metrics.warnings.filter((w) => w.severity !== "info").length + after.constraints.warnings.length,
  };
}

// ─── Resource what-if (engine 1.1.0): absent operators, machine counts ──────
// The optimizer's what-if (optimizer/whatIf.ts) brought to the analytics page.
// The current layout is re-EVALUATED with the change (it is never repaired),
// and the optimizer input with the change is returned so the page can
// re-OPTIMISE in the worker. Nothing is saved.

export interface ResourceChange {
  /** Operators to mark absent (ids). */
  absent: readonly string[];
  /** Machine type → new count on the line. */
  machines: Readonly<Record<string, number>>;
}

export type ResourceWhatIf =
  | {
      ok: true;
      changes: WhatIfChange[];
      /** Optimizer input with the change applied (from the document's own snapshot). */
      input: OptimizerInput;
      /** The current layout evaluated with the change. */
      currentAfter: LayoutEvaluation;
      /** What the change does to the current layout, in words. */
      explanation: string[];
    }
  | { ok: false; reason: string };

export function resourceWhatIf(doc: Pick<LayoutDocument, "layout" | "rules" | "context" | "manualSmvReviews">, change: ResourceChange): ResourceWhatIf {
  const base = optimizerInputFromDocument(doc);
  if (!base) return { ok: false, reason: "This layout's stored data has no machine inventory (for example an imported layout), so a re-optimisation cannot know which machines exist." };
  const changes: WhatIfChange[] = [
    ...change.absent.map((operatorId) => ({ kind: "operatorAbsent" as const, operatorId })),
    ...Object.entries(change.machines).map(([mcType, count]) => ({ kind: "machineCount" as const, mcType, count })),
  ];
  const input = applyInputChanges(base, changes);
  const absent = new Set(change.absent);
  const operators = doc.context.operators.map((o) => (absent.has(o.id) ? { ...o, present: false } : o));
  const machineInventory = doc.context.machineInventory === null ? null : { ...doc.context.machineInventory, ...change.machines };
  const currentAfter = evaluateDocument({
    rules: doc.rules,
    context: { ...doc.context, operators, machineInventory },
    layout: { ...doc.layout, availableOperatorIds: operators.filter((o) => o.present).map((o) => o.id) },
  });
  const names = new Map(doc.context.operators.map((o) => [o.id, o.name]));
  const explanation: string[] = [];
  for (const id of change.absent) {
    const ws = doc.layout.workstations.filter((w) => w.operator.trim() === id).map((w) => `WS${w.no}`);
    explanation.push(`${names.get(id) ?? id} (${id}) absent${ws.length ? `: ${ws.join(", ")} lose their operator.` : ": not used in this layout."}`);
  }
  for (const [mc, count] of Object.entries(change.machines)) {
    const used = currentAfter.constraints.machinesUsed[mc] ?? 0;
    explanation.push(`${mc} machines: ${doc.context.machineInventory?.[mc] ?? 0} → ${count}${used > count ? ` (this layout uses ${used}).` : "."}`);
  }
  return { ok: true, changes, input, currentAfter, explanation };
}
