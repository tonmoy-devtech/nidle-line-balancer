import { Gauge } from "lucide-react";
import * as ui from "../../common/uiClasses.ts";
import ProvisionalBadge from "../../common/ProvisionalBadge.tsx";
import { formatKpi, formatNumber } from "../../../utils/line-balancing/kpiFormat.ts";
import type { RuleSensitivity } from "../../../utils/line-balancing/optimizer/ruleSensitivity.ts";

const signed = (x: number | null, d: number) => (x === null ? "—" : `${x > 0 ? "+" : ""}${formatNumber(x, d)}`);

/**
 * Which provisional rule limits Maximum Output's balance efficiency. Every
 * number is the engine's evaluation of a re-run with that rule relaxed.
 */
export default function LimitingRulePanel({ sensitivity, whereToChange }: { sensitivity: RuleSensitivity; whereToChange: string }) {
  const { baseline, relaxations, limiting } = sensitivity;
  const limit = relaxations.find((r) => r.key === limiting) ?? null;
  const all = relaxations.find((r) => r.key === "all") ?? null;
  return (
    <section className={`${ui.card} p-4`} aria-labelledby="limiting-rule-heading">
      <h2 id="limiting-rule-heading" className="flex items-center gap-2 text-sm font-semibold">
        <Gauge size={16} className="text-[#7367f0]" aria-hidden /> Which rule limits balance efficiency? <ProvisionalBadge />
      </h2>
      <p className="mt-1 text-xs text-gray-600 dark:text-gray-300">
        Maximum Output re-run with one provisional rule relaxed at a time. Baseline: balance {formatKpi("balanceEfficiencyPct", baseline.balanceEfficiencyPct)},
        predicted output {formatKpi("predictedOutput", baseline.predictedOutput)}. The optimizer is a heuristic, so a relaxed run can occasionally come out lower.
      </p>
      {limit && limit.balanceGainPct !== null ? (
        <p className={`mt-2 ${ui.notice.warn}`} role="status">
          <b>{limit.label}</b> is the limiting rule: relaxing it from {limit.from} to {limit.to} raises balance efficiency by {signed(limit.balanceGainPct, 1)} points
          (to {formatKpi("balanceEfficiencyPct", limit.balanceEfficiencyPct)}). Change it for this run in {whereToChange}, or confirm it with the business.
        </p>
      ) : all && all.balanceGainPct !== null && all.balanceGainPct > 0.05 ? (
        <p className={`mt-2 ${ui.notice.info}`} role="status">No single rule limits balance on its own; relaxing all of them together gives {signed(all.balanceGainPct, 1)} points.</p>
      ) : (
        <p className={`mt-2 ${ui.notice.ok}`} role="status">No provisional rule limits balance efficiency for this run.</p>
      )}
      <div className={`mt-3 ${ui.tableWrap}`}>
        <table className="w-full min-w-[560px] text-xs">
          <thead>
            <tr>{["Rule", "Now → relaxed", "Balance eff.", "Change", "Predicted output", "Change"].map((h, i) => <th key={i} scope="col" className={ui.th}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {relaxations.map((r) => (
              <tr key={r.key} className={`border-t border-gray-100 dark:border-gray-800 ${r.key === limiting ? "bg-amber-50 dark:bg-amber-500/10" : ""}`}>
                <th scope="row" className={`${ui.td} text-left font-medium`}>{r.label}</th>
                <td className={ui.td}>{r.from} → {r.to}</td>
                <td className={`${ui.td} font-mono`}>{r.feasible ? formatKpi("balanceEfficiencyPct", r.balanceEfficiencyPct) : "No feasible layout"}</td>
                <td className={`${ui.td} font-mono`}>{signed(r.balanceGainPct, 1)}</td>
                <td className={`${ui.td} font-mono`}>{r.feasible ? formatKpi("predictedOutput", r.predictedOutput) : "—"}</td>
                <td className={`${ui.td} font-mono`}>{signed(r.predictedOutputGain, 1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
