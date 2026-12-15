// AI Suggest benchmark on the SIMULATED dataset (not NIDLE production data).
//
//   npm run bench:suggest                       # proximity rule on (default), support on
//   LB_GAP=off npm run bench:suggest            # proximity rule off
//   LB_GAP=2 LB_SUPPORT=off npm run bench:suggest
//   LB_OUT=after.json LB_COMPARE=docs/ai-suggest-improvement/results/baseline-before.json npm run bench:suggest
//
// Same inputs for every run: target efficiency 85 %, balance tolerance 10 %,
// NPT 0 %, default provisional rules, target = Planned MP × 60 × 0.85 ÷ Style
// SMV. 5 styles × lines (LB_LINES, default L01,L05,L09) × Planned MP 12, 16,
// 20, 25, 30. Every number comes from the engine's evaluation of the layout.
import { readFileSync, writeFileSync } from "node:fs";
import { LINE_BALANCING_DATASET as DS } from "../src/static-data/line-balancing/index.ts";
import { optimizerInputForStyle } from "../src/utils/line-balancing/optimizer/optimizerInput.ts";
import { runOptimizerJob } from "../src/utils/line-balancing/optimizer/optimizerJob.ts";
import { mergedGroupProximityViolations, supportProximityViolations } from "../src/utils/line-balancing/workstationProximity.ts";

const GAP = process.env.LB_GAP ?? "1";
const LINES = (process.env.LB_LINES ?? "L01,L05,L09").split(",");
const MPS = [12, 16, 20, 25, 30];
const OUT = process.env.LB_OUT ?? "bench-ai-suggest.json";
const gap = GAP === "off" ? undefined : Number(GAP);
const f = (x: number | null | undefined, d = 1) => (x == null ? "—" : x.toFixed(d));

interface Row {
  style: string; line: string; mp: number; target: number; obj: string; status: string; reason?: string | null;
  feasible?: boolean; people?: number; ws?: number; stdBn?: number | null; predBn?: number | null; stdOut?: number | null; predOut?: number | null;
  bal?: number | null; loss?: number | null; predEff?: number | null; util?: number; idlePct?: number; under70?: number;
  splitOps?: number; mergedUnits?: number; supportWs?: number; mergeProx?: number; supportProx?: number; warnings?: number; meets?: boolean;
}

const rows: Row[] = [];
for (const style of DS.styles) {
  const smv = style.ob.reduce((s, o) => s + o.smv, 0);
  for (const line of LINES) {
    for (const mp of MPS) {
      const target = Math.round((mp * 60 * 0.85) / smv);
      const input = {
        ...optimizerInputForStyle(DS, style.id, line, { plannedMP: mp, balanceTolerancePct: 10, targetEfficiencyPct: 85, targetOutputPerHour: target, expectedNptPct: 0, supportMode: "minutes" }, { mergedWorkstationMaxGap: gap }),
        ...(process.env.LB_SUPPORT === "off" ? { useSupport: false } : {}),
      };
      for (const alt of runOptimizerJob(input).alternatives) {
        const base = { style: style.item, line, mp, target, obj: alt.objective };
        if (alt.status !== "ok" || !alt.evaluation || !alt.layout) { rows.push({ ...base, status: alt.status, reason: alt.reason }); continue; }
        const m = alt.evaluation.metrics;
        const k = m.kpis;
        const active = m.units.filter((u) => u.active);
        const bn = k.bottleneckWorkload ?? 0;
        // Utilisation = each operator's standard load ÷ the standard bottleneck (100 % = no idle time).
        const util = active.map((u) => (bn > 0 ? (u.load ?? 0) / bn : 0));
        const mean = util.reduce((s, x) => s + x, 0) / Math.max(1, util.length);
        // Proximity is measured with gap 1 even when the rule is off, so runs are comparable.
        const layout = alt.layout;
        rows.push({
          ...base, status: "ok", feasible: alt.evaluation.feasible, people: k.layoutPeople, ws: m.workstations.length,
          stdBn: k.bottleneckWorkload, predBn: k.predictedBottleneckWorkload, stdOut: k.standardPaceOutput, predOut: k.predictedOutput,
          bal: k.balanceEfficiencyPct, loss: k.balancingLossPct, predEff: k.predictedLineEfficiencyPct,
          util: mean * 100, idlePct: (1 - mean) * 100, under70: util.filter((u) => u < 0.7).length,
          splitOps: m.operations.filter((o) => o.assignedWsNos.length > 1).length,
          mergedUnits: active.filter((u) => u.kind === "merged").length,
          supportWs: m.workstations.filter((w) => w.supportBudget > 0).length,
          mergeProx: mergedGroupProximityViolations(layout.mergeConfigs ?? [], layout.workstations.map((w) => w.no), 1).length,
          supportProx: supportProximityViolations(layout.workstations, 1).length,
          warnings: [...m.warnings, ...alt.evaluation.constraints.warnings].filter((w) => w.severity === "warning").length,
          meets: (k.predictedOutput ?? 0) >= target,
        });
      }
    }
  }
}
writeFileSync(OUT, JSON.stringify(rows, null, 1));

const max = rows.filter((r) => r.obj === "maxOutput");
console.log(`Maximum Output · proximity gap ${GAP} · support ${process.env.LB_SUPPORT === "off" ? "off" : "on"} · ${OUT}`);
for (const r of max) {
  const tag = `${r.style.padEnd(10)} ${r.line} MP${String(r.mp).padEnd(2)}`;
  if (r.status !== "ok") { console.log(`${tag} — ${r.status}: ${String(r.reason).slice(0, 90)}`); continue; }
  console.log(`${tag} ppl ${r.people} ws ${r.ws} BN ${f(r.stdBn, 3)}/${f(r.predBn, 3)} out ${f(r.stdOut)}/${f(r.predOut)} bal ${f(r.bal)}% loss ${f(r.loss)}% eff ${f(r.predEff)}% idle ${f(r.idlePct)}% <70% ${r.under70} split ${r.splitOps} merged ${r.mergedUnits} sup ${r.supportWs} prox ${(r.mergeProx ?? 0) + (r.supportProx ?? 0)} warn ${r.warnings}`);
}
const ok = max.filter((r) => r.status === "ok");
const sorted = ok.map((r) => r.bal ?? 0).sort((a, b) => a - b);
console.log(`\n${ok.length}/${max.length} feasible · balance min ${f(sorted[0])} median ${f(sorted[Math.floor((sorted.length - 1) / 2)])} max ${f(sorted[sorted.length - 1])} · ≥ 85 %: ${sorted.filter((b) => b >= 85).length} · ` +
  `proximity violations (gap 1): ${ok.reduce((s, r) => s + (r.mergeProx ?? 0) + (r.supportProx ?? 0), 0)} · predicted ≥ target: ${ok.filter((r) => r.meets).length}`);

if (process.env.LB_COMPARE) {
  const before = (JSON.parse(readFileSync(process.env.LB_COMPARE, "utf8")) as Row[]).filter((r) => r.obj === "maxOutput");
  const key = (r: Row) => `${r.style}|${r.line}|${r.mp}`;
  const now = new Map(ok.map((r) => [key(r), r]));
  let better = 0, same = 0, worse = 0;
  for (const b of before) {
    const a = now.get(key(b));
    if (b.status !== "ok" || !a) continue;
    const d = (a.predOut ?? 0) - (b.predOut ?? 0);
    if (d > 1e-6) better++; else if (d < -1e-6) worse++; else same++;
  }
  console.log(`vs ${process.env.LB_COMPARE}: predicted output better ${better}, same ${same}, worse ${worse}`);
}
