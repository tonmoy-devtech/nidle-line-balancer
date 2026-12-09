// ─── Rule-based explanations ────────────────────────────────────────────────
// Explains a generated layout from its FINAL state (plan + engine evaluation),
// so no statement can drift from the numbers shown. No LLM; plain rules.
// `quantified: false` marks statements that carry no computed number.
import { normalizeMcType } from "../lineBalancingValidation.ts";
import type { Explanation, LayoutAlternative } from "../../../types/pre-production/lineBalancingOptimizer.types.ts";
import { rejectionCounts, unitLoad, unitMachines } from "./operatorAssignment.ts";
import type { OptimizerSession } from "./objectives.ts";

const f2 = (x: number) => x.toFixed(2);
const f3 = (x: number) => x.toFixed(3);
const LOW_MARGIN = 0.05;

export function explainAlternative(session: OptimizerSession, alt: LayoutAlternative): Explanation[] {
  const out: Explanation[] = [];
  const { plan, evaluation, layout, assignment } = alt;
  if (!plan || !evaluation || !layout || !assignment) return out;
  const k = evaluation.metrics.kpis;
  const graph = session.graph;
  const opName = (seq: number) => graph.tasks.get(seq)?.operation ?? `seq ${seq}`;
  const operatorName = (id: string) => session.input.operators.find((o) => o.id === id)?.name ?? id;

  // ── Layout summary ──
  out.push({ scope: "layout", quantified: true, text:
    `${alt.label}: ${k.layoutMP} operators on ${layout.workstations.length} workstations. ` +
    `Target cycle ${f3(plan.cycle)} min; standard bottleneck ${k.bottleneckWorkload === null ? "—" : f3(k.bottleneckWorkload)} min; ` +
    `predicted output ${k.predictedOutput === null ? "—" : f2(k.predictedOutput)} pcs/hr (engine, incl. operator performance and NPT).` });
  out.push({ scope: "layout", quantified: alt.optimality.outputUpperBound !== null || alt.optimality.manpowerLowerBound !== null, text: `${alt.optimality.method} ${alt.optimality.note}` });

  // ── Per workstation ──
  const unitOf = new Map<number, number>();
  plan.units.forEach((u, ui) => u.forEach((i) => unitOf.set(i, ui)));
  const firstWs = new Map<number, number>();
  plan.stations.forEach((st, i) => st.tasks.forEach((t) => firstWs.set(t.seq, Math.min(firstWs.get(t.seq) ?? Infinity, i + 1))));

  plan.stations.forEach((st, i) => {
    const wsNo = i + 1;
    const ws = evaluation.metrics.workstations.find((w) => w.no === wsNo);
    for (const t of st.tasks) {
      const task = graph.tasks.get(t.seq);
      if (!task) continue;
      const preds = task.preds.map((p) => `seq ${p} on WS${firstWs.get(p)}`).join(", ");
      out.push({ scope: "workstation", wsNo, seq: t.seq, quantified: true, text:
        `WS${wsNo}: "${task.operation}" (seq ${t.seq}, ${task.mcType}, SMV ${f2(task.smv)}, RPW ${f2(task.rpw)}). ` +
        (preds ? `Its predecessors (${preds}) are on earlier or the same stations. ` : "It has no predecessor. ") +
        (st.split ? `SMV ${f2(task.smv)} exceeds the target cycle ${f3(plan.cycle)}, so it runs on ${st.split.count} parallel stations (${f3(st.load)} min each).`
          : `Station load ${f3(st.load)} min ≤ target cycle ${f3(plan.cycle)} min.`) });
    }
    const machine = st.machine;
    if (machine) {
      const used = plan.stations.filter((s) => s.machine === machine).length;
      out.push({ scope: "workstation", wsNo, quantified: true, text:
        `WS${wsNo} is a ${machine} station: its machine operations need ${machine}; the layout uses ${used} of ${session.input.machineInventory[machine] ?? 0} ${machine} machines on the line.` });
    } else {
      out.push({ scope: "workstation", wsNo, quantified: false, text: `WS${wsNo} is a helper / manual station (no sewing machine needed).` });
    }
    if (st.support) {
      out.push({ scope: "workstation", wsNo, seq: st.support.seq, quantified: true, text:
        `WS${wsNo} gives ${f2(st.support.minutes)} support minutes per hour to "${opName(st.support.seq)}" (the bottleneck), keeping ${f2(60 - st.support.minutes)} minutes for its own work.` });
    }
    const unitIndex = unitOf.get(i) ?? -1;
    const unit = plan.units[unitIndex] ?? [i];
    if (unit.length > 1 && unit[0] === i) {
      out.push({ scope: "workstation", wsNo, quantified: true, text:
        `WS${unit.map((x) => x + 1).join(" + WS")} are worked by one operator: combined load ${f3(unitLoad(plan, unit))} min ≤ target cycle ${f3(plan.cycle)} min, saving ${unit.length - 1} operator(s).` });
    }
    if (unit[0] === i && ws) {
      const operatorId = assignment[unitIndex] ?? "";
      const counts = rejectionCounts(session.ctx, plan, unit);
      const skills = unitMachines(plan, unit).map((mc) => {
        const s = session.input.machineSkills.find((x) => x.operatorId === operatorId && normalizeMcType(x.mcType) === mc);
        return `${mc} skill ${s ? f2(s.performance) : "—"} (minimum ${f2(session.rules.minSkillPerformance)})`;
      });
      const sources = ws.entries.map((e) =>
        `${opName(e.seq)}: performance ${f2(e.performance.performance)} from ${e.performance.source === "history" ? `${e.performance.sampleCount} IoT samples` : e.performance.source === "machineSkill" ? `machine skill (${e.performance.sampleCount} samples, below 30)` : "standard 100 % (no data)"}`);
      out.push({ scope: "operator", wsNo, operatorId, quantified: true, text:
        `Operator ${operatorName(operatorId)} (${operatorId}) on WS${unit.map((x) => x + 1).join("+")}: ${skills.length ? skills.join(", ") + "; " : ""}${sources.join("; ")}. ` +
        `${counts.eligible} operators were qualified; rejected — ${counts.absent} absent, ${counts.skill} below the skill minimum, ${counts.training} not trained.` });
    }
  });

  // ── Diagnosis ──
  const bottleneck = evaluation.metrics.operations
    .filter((o) => o.predictedWorkload !== null)
    .sort((a, b) => (b.predictedWorkload ?? 0) - (a.predictedWorkload ?? 0))[0];
  if (bottleneck && bottleneck.predictedWorkload !== null) {
    out.push({ scope: "diagnosis", seq: bottleneck.seq, quantified: true, text:
      `Predicted bottleneck: "${bottleneck.operation}" (seq ${bottleneck.seq}) at ${f3(bottleneck.predictedWorkload)} min/pc on WS${bottleneck.assignedWsNos.join(", WS")}; ` +
      `standard workload ${bottleneck.workload === null ? "—" : f3(bottleneck.workload)} min/pc.` });
  }
  const over = evaluation.metrics.operations.filter((o) => o.controlStatus === "over");
  if (over.length > 0) {
    out.push({ scope: "diagnosis", quantified: true, text:
      `${over.length} operation(s) above UCL ${k.ucl === null ? "—" : f3(k.ucl)} min: ${over.map((o) => `${o.operation} ${f3(o.workload ?? 0)}`).join(", ")}.` });
  }
  const idle = evaluation.metrics.warnings.filter((w) => w.code === "IDLE_ASSIGN_CAPACITY" || w.code === "SUPPORT_MINUTES_UNUSED");
  if (idle.length > 0) out.push({ scope: "diagnosis", quantified: true, text: `Idle minutes: ${idle.map((w) => w.message).join(" ")}` });
  if (alt.skillFit?.minSkillMargin !== null && alt.skillFit?.minSkillMargin !== undefined && alt.skillFit.minSkillMargin < LOW_MARGIN) {
    out.push({ scope: "diagnosis", quantified: true, text:
      `Lowest skill margin is ${f2(alt.skillFit.minSkillMargin)} above the minimum — an operator is close to the skill limit (operational risk).` });
  }
  const used = new Set(assignment);
  const spare = session.input.operators.filter((o) => o.present && !used.has(o.id)).length;
  out.push({ scope: "diagnosis", quantified: true, text: `${spare} present operator(s) are not used by this layout.` });
  return out;
}
