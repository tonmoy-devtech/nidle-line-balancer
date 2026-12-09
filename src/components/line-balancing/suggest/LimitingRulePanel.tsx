import { Ban, Gauge, Play } from "lucide-react";
import * as ui from "../../common/uiClasses.ts";
import Spinner from "../../common/Spinner.tsx";
import ProvisionalBadge from "../../common/ProvisionalBadge.tsx";
import { useRuleCheck } from "../../../hooks/useOptimizerWorker.ts";
import { formatElapsed, formatKpi, formatNumber } from "../../../utils/line-balancing/kpiFormat.ts";
import type { OptimizerInput } from "../../../types/pre-production/lineBalancingOptimizer.types.ts";
import type { RuleSensitivity } from "../../../utils/line-balancing/optimizer/ruleSensitivity.ts";

/** Signed display; values that round to zero show as 0 (never "-0.0"). */
const signed = (x: number | null, d: number) => {
  if (x === null) return "—";
  if (Math.abs(x) < 0.5 * 10 ** -d) return formatNumber(0, d);
  return `${x > 0 ? "+" : ""}${formatNumber(x, d)}`;
};

/** Gain (percentage points) below which relaxing rules counts as "no effect". */
const NO_EFFECT_PCT = 0.05;

/** The engine's evaluation of each re-run with one rule relaxed. */
function LimitingRuleResult({ sensitivity, whereToChange }: { sensitivity: RuleSensitivity; whereToChange: string }) {
  const { baseline, relaxations, limiting } = sensitivity;
  const limit = relaxations.find((r) => r.key === limiting) ?? null;
  const all = relaxations.find((r) => r.key === "all") ?? null;
  const allGains = all !== null && all.balanceGainPct !== null && all.balanceGainPct > NO_EFFECT_PCT;
  if (!limit && !allGains) {
    return <p className={`mt-2 ${ui.notice.ok}`} role="status">No provisional rule limits balance efficiency for this run.</p>;
  }
  return (
    <>
      <p className="mt-2 text-xs text-gray-600 dark:text-gray-300">
        Baseline: balance {formatKpi("balanceEfficiencyPct", baseline.balanceEfficiencyPct)}, predicted output {formatKpi("predictedOutput", baseline.predictedOutput)}.
        The optimizer is a heuristic, so a relaxed run can occasionally come out lower.
      </p>
      {limit && limit.balanceGainPct !== null ? (
        <p className={`mt-2 ${ui.notice.warn}`} role="status">
          <b>{limit.label}</b> is the limiting rule: relaxing it from {limit.from} to {limit.to} raises balance efficiency by {signed(limit.balanceGainPct, 1)} points
          (to {formatKpi("balanceEfficiencyPct", limit.balanceEfficiencyPct)}). Change it for this run in {whereToChange}, or confirm it with the business.
        </p>
      ) : (
        <p className={`mt-2 ${ui.notice.info}`} role="status">No single rule limits balance on its own; relaxing all of them together gives {signed(all?.balanceGainPct ?? null, 1)} points.</p>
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
    </>
  );
}

/**
 * Which provisional rule limits Maximum Output's balance efficiency. Runs only
 * when asked (simplification Phase 3): it re-runs Maximum Output several times,
 * so it is no longer part of every AI Suggest run. A result is shown only for
 * the inputs it was computed from.
 */
export default function LimitingRulePanel({ input, inputKey, whereToChange }: { input: OptimizerInput; inputKey: string; whereToChange: string }) {
  const { state, client } = useRuleCheck();
  const current = "inputKey" in state && state.inputKey === inputKey;
  return (
    <section className={`${ui.card} p-4`} aria-labelledby="limiting-rule-heading">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id="limiting-rule-heading" className="flex items-center gap-2 text-sm font-semibold">
            <Gauge size={16} className="text-[#7367f0]" aria-hidden /> Which rule limits balance efficiency? <ProvisionalBadge />
          </h2>
          <p className="mt-1 text-xs text-gray-600 dark:text-gray-300">Re-runs Maximum Output with one provisional rule relaxed at a time. Takes a few seconds in the background.</p>
        </div>
        {state.status === "running" && current ? (
          <button type="button" className={ui.buttonSecondary} onClick={() => client.cancel()}><Spinner size="xs" /> Checking… <Ban size={12} aria-hidden /> Cancel</button>
        ) : (
          <button type="button" className={ui.buttonSecondary} onClick={() => client.run(input, inputKey)}>
            <Play size={14} aria-hidden /> {state.status === "done" && current ? "Check again" : "Check rules"}
          </button>
        )}
      </div>
      {state.status === "done" && current && (
        <>
          <LimitingRuleResult sensitivity={state.result} whereToChange={whereToChange} />
          <p className="mt-2 text-[11px] text-gray-500 dark:text-gray-400">Checked in {formatElapsed(state.elapsedMs)}.</p>
        </>
      )}
      {state.status === "failed" && current && <p className={`mt-2 ${ui.notice.error}`} role="alert">{state.message}</p>}
    </section>
  );
}
