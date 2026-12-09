// ─── What-if analysis ───────────────────────────────────────────────────────
// Parameter changes (attendance, machines, target, manpower, NPT) RE-OPTIMISE
// with the same objective. Manual edits (move an operation, assign an
// operator) RE-EVALUATE the edited layout — they are never silently repaired;
// if an edit breaks a rule the result says so (feasible = false).
import { evaluateLayout, type LayoutEvaluation } from "../layoutEvaluation.ts";
import { normalizeOperator } from "../lineBalancingValidation.ts";
import type { LayoutInput } from "../../../types/pre-production/lineBalancing.types.ts";
import type { LayoutAlternative, OptimizerInput } from "../../../types/pre-production/lineBalancingOptimizer.types.ts";
import { compareAlternatives } from "./layoutComparison.ts";
import { constraintContextFor } from "./layoutMaterializer.ts";
import { OBJECTIVE_LABELS, optimizeBestSkillFit, optimizeMaxOutput, optimizeMinManpower } from "./objectives.ts";
import { resolveRules } from "./provisionalRules.ts";
import { machineUtilizationPct, skillFitSummary } from "./layoutSummaries.ts";

export type WhatIfChange =
  | { kind: "operatorAbsent"; operatorId: string }
  | { kind: "operatorPresent"; operatorId: string }
  | { kind: "machineCount"; mcType: string; count: number }
  | { kind: "targetOutput"; value: number | null }
  | { kind: "plannedMP"; value: number }
  | { kind: "expectedNpt"; value: number }
  | { kind: "moveOperation"; seq: number; fromWsNo: number; toWsNo: number }
  | { kind: "assignOperator"; wsNo: number; operatorId: string };

export interface KpiDelta {
  key: string;
  label: string;
  unit: string;
  before: number | null;
  after: number | null;
  delta: number | null;
}

export interface WhatIfResult {
  mode: "reoptimize" | "manualEdit";
  input: OptimizerInput;
  before: LayoutAlternative;
  after: LayoutAlternative;
  deltas: KpiDelta[];
  explanation: string[];
}

const MANUAL = new Set<WhatIfChange["kind"]>(["moveOperation", "assignOperator"]);

export function applyInputChanges(input: OptimizerInput, changes: readonly WhatIfChange[]): OptimizerInput {
  let operators = input.operators.map((o) => ({ ...o }));
  const machineInventory = { ...input.machineInventory };
  const settings = { ...input.settings };
  for (const c of changes) {
    if (c.kind === "operatorAbsent") operators = operators.map((o) => (o.id === c.operatorId ? { ...o, present: false } : o));
    if (c.kind === "operatorPresent") operators = operators.map((o) => (o.id === c.operatorId ? { ...o, present: true } : o));
    if (c.kind === "machineCount") machineInventory[c.mcType] = c.count;
    if (c.kind === "targetOutput") settings.targetOutputPerHour = c.value;
    if (c.kind === "plannedMP") settings.plannedMP = c.value;
    if (c.kind === "expectedNpt") settings.expectedNptPct = c.value;
  }
  return { ...input, operators, machineInventory, settings };
}

function applyManualEdits(layout: LayoutInput, changes: readonly WhatIfChange[]): LayoutInput {
  const next: LayoutInput = { ...layout, workstations: layout.workstations.map((w) => ({ ...w, assignOps: w.assignOps.map((r) => ({ ...r })) })) };
  for (const c of changes) {
    if (c.kind === "moveOperation") {
      const from = next.workstations.find((w) => w.no === c.fromWsNo);
      const to = next.workstations.find((w) => w.no === c.toWsNo);
      const ref = from?.assignOps.find((r) => r.seq === c.seq);
      if (from && to && ref) {
        from.assignOps = from.assignOps.filter((r) => r.seq !== c.seq);
        to.assignOps.push(ref);
      }
    }
    if (c.kind === "assignOperator") {
      const ws = next.workstations.find((w) => w.no === c.wsNo);
      if (ws) ws.operator = c.operatorId;
    }
  }
  return next;
}

function manualAlternative(base: LayoutAlternative, input: OptimizerInput, layout: LayoutInput, evaluation: LayoutEvaluation): LayoutAlternative {
  const rules = resolveRules(input.rules);
  return {
    ...base,
    status: "ok",
    reason: evaluation.feasible ? null : "The edited layout breaks at least one hard constraint (see warnings).",
    plan: null,
    assignment: null,
    layout,
    evaluation,
    skillFit: skillFitSummary(input, rules, layout, evaluation),
    machineUtilizationPct: machineUtilizationPct(input, evaluation),
    explanations: [],
    optimality: { method: "Manual edit — re-evaluated, not re-optimised.", provenOptimal: false, outputUpperBound: null, manpowerLowerBound: null, note: "" },
  };
}

function deltas(before: LayoutAlternative, after: LayoutAlternative): KpiDelta[] {
  return compareAlternatives([before]).map((row) => {
    const b = row.values[before.objective];
    const a = compareAlternatives([{ ...after, objective: before.objective }]).find((r) => r.key === row.key)?.values[before.objective] ?? null;
    return { key: row.key, label: row.label, unit: row.unit, before: b, after: a, delta: a === null || b === null ? null : a - b };
  });
}

const fmt = (x: number | null, d = 2) => (x === null ? "—" : x.toFixed(d));

export function runWhatIf(baseInput: OptimizerInput, baseline: LayoutAlternative, changes: readonly WhatIfChange[]): WhatIfResult {
  const input = applyInputChanges(baseInput, changes);
  const manual = changes.some((c) => MANUAL.has(c.kind));
  const explanation: string[] = [];
  const name = (id: string) => baseInput.operators.find((o) => o.id === id)?.name ?? id;

  for (const c of changes) {
    if (c.kind === "operatorAbsent") {
      const ws = baseline.layout?.workstations.filter((w) => normalizeOperator(w.operator) === c.operatorId).map((w) => `WS${w.no}`) ?? [];
      explanation.push(`${name(c.operatorId)} (${c.operatorId}) marked absent${ws.length ? ` — previously on ${ws.join(", ")}` : " — not used in the current layout"}.`);
    }
    if (c.kind === "operatorPresent") explanation.push(`${name(c.operatorId)} (${c.operatorId}) marked present.`);
    if (c.kind === "machineCount") explanation.push(`${c.mcType} machines on the line set to ${c.count} (was ${baseInput.machineInventory[c.mcType] ?? 0}).`);
    if (c.kind === "targetOutput") explanation.push(`Target output set to ${fmt(c.value)} pcs/hr.`);
    if (c.kind === "plannedMP") explanation.push(`Planned manpower set to ${c.value}.`);
    if (c.kind === "expectedNpt") explanation.push(`Expected NPT set to ${c.value} %.`);
    if (c.kind === "moveOperation") explanation.push(`Operation seq ${c.seq} moved from WS${c.fromWsNo} to WS${c.toWsNo} (manual edit).`);
    if (c.kind === "assignOperator") explanation.push(`${name(c.operatorId)} (${c.operatorId}) assigned to WS${c.wsNo} (manual edit).`);
  }

  let after: LayoutAlternative;
  if (manual) {
    if (!baseline.layout) throw new Error("Manual what-if needs a baseline layout.");
    const edited = applyManualEdits(baseline.layout, changes);
    edited.availableOperatorIds = input.operators.filter((o) => o.present).map((o) => o.id);
    edited.settings = { ...edited.settings, ...input.settings, supportMode: "minutes" };
    const evaluation = evaluateLayout(edited, constraintContextFor(input, resolveRules(input.rules)));
    after = manualAlternative(baseline, input, edited, evaluation);
    if (!evaluation.feasible) {
      const errs = [...evaluation.metrics.warnings, ...evaluation.constraints.warnings].filter((w) => w.severity === "error");
      explanation.push(`The edited layout is NOT feasible: ${errs.map((w) => w.message).join(" ")}`);
    }
  } else if (baseline.objective === "maxOutput") {
    after = optimizeMaxOutput(input);
  } else if (baseline.objective === "minManpower") {
    after = optimizeMinManpower(input, optimizeMaxOutput(input));
  } else {
    after = optimizeBestSkillFit(input, optimizeMaxOutput(input));
  }

  if (after.status !== "ok") {
    explanation.push(`${OBJECTIVE_LABELS[baseline.objective]}: no feasible layout after the change — ${after.reason}`);
  } else if (!manual && baseline.layout && after.layout) {
    const before = new Map(baseline.layout.workstations.map((w) => [w.assignOps.map((r) => r.seq).join(","), w.operator]));
    for (const w of after.layout.workstations) {
      const key = w.assignOps.map((r) => r.seq).join(",");
      const prev = before.get(key);
      if (prev !== undefined && prev !== w.operator) explanation.push(`Operations ${key} now run by ${name(w.operator)} instead of ${name(prev)}.`);
    }
  }

  const d = after.status === "ok" ? deltas(baseline, after) : [];
  const show = (key: string) => d.find((x) => x.key === key);
  for (const key of ["predictedOutput", "manpower", "predictedBottleneck", "balanceEfficiency"]) {
    const x = show(key);
    if (x && x.delta !== null && Math.abs(x.delta) > 1e-9) {
      explanation.push(`${x.label}: ${fmt(x.before)} → ${fmt(x.after)} (${x.delta > 0 ? "+" : ""}${fmt(x.delta)} ${x.unit}).`);
    }
  }
  return { mode: manual ? "manualEdit" : "reoptimize", input, before: baseline, after, deltas: d, explanation };
}
