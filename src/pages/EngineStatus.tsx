import { useMemo } from "react";
import { Tag } from "primereact/tag";
import { CheckCircle2, Cpu, XCircle } from "lucide-react";
import PageHeader from "../components/common/PageHeader.tsx";
import StorageSelfTestPanel from "../components/line-balancing/StorageSelfTestPanel.tsx";
import { ROUTES } from "../utils/app/navigation.ts";
import { computeLayoutMetrics } from "../utils/line-balancing/index.ts";
import {
  ENGINE_SMOKE_EXPECTED,
  ENGINE_SMOKE_SAMPLE,
} from "../static-data/line-balancing/engineSmokeSample.ts";

const LABELS: Record<keyof typeof ENGINE_SMOKE_EXPECTED, { label: string; unit: string }> = {
  styleSmv: { label: "Style SMV", unit: "min/pc" },
  pitchTime: { label: "Pitch time (CL)", unit: "min/pc" },
  bottleneckWorkload: { label: "Bottleneck workload", unit: "min/pc" },
  potentialOutput: { label: "Potential output", unit: "pcs/hr" },
  standardPaceOutput: { label: "Standard-pace output", unit: "pcs/hr" },
  balanceEfficiencyPct: { label: "Balance efficiency", unit: "%" },
  plannedLineEfficiencyPct: { label: "Line efficiency (planned)", unit: "%" },
};

const TOLERANCE = 1e-9;

/**
 * Engine check (/engine-check) — runs the audited engine in the browser and
 * compares its KPIs with the independently derived specification values.
 */
export default function EngineStatus() {
  const rows = useMemo(() => {
    const { kpis } = computeLayoutMetrics(ENGINE_SMOKE_SAMPLE);
    return (Object.keys(ENGINE_SMOKE_EXPECTED) as (keyof typeof ENGINE_SMOKE_EXPECTED)[]).map((key) => {
      const actual = kpis[key];
      const expected = ENGINE_SMOKE_EXPECTED[key];
      const pass = typeof actual === "number" && Math.abs(actual - expected) <= TOLERANCE * Math.max(1, expected);
      return { key, ...LABELS[key], expected, actual, pass };
    });
  }, []);
  const allPass = rows.every((r) => r.pass);

  return (
    <div className="mx-auto max-w-3xl">
        <PageHeader title={ROUTES.engineCheck.title} description={ROUTES.engineCheck.description} />

        <section className="rounded-lg bg-white dark:bg-[#1a2232] shadow-sm p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-semibold">
              <Cpu size={18} aria-hidden /> Engine smoke check (5-operation worked example)
            </h2>
            <Tag
              value={allPass ? "All values match the specification" : "Mismatch found"}
              severity={allPass ? "success" : "danger"}
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500 dark:text-gray-400 border-b border-gray-200 dark:border-gray-700">
                  <th className="py-2 pr-3 font-semibold">Metric</th>
                  <th className="py-2 pr-3 font-semibold text-right">Expected</th>
                  <th className="py-2 pr-3 font-semibold text-right">Engine</th>
                  <th className="py-2 font-semibold">Unit</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key} className="border-b border-gray-100 dark:border-gray-800 last:border-0">
                    <td className="py-2 pr-3">{r.label}</td>
                    <td className="py-2 pr-3 text-right font-mono">{r.expected.toFixed(2)}</td>
                    <td className="py-2 pr-3 text-right font-mono">{r.actual === null ? "—" : r.actual.toFixed(2)}</td>
                    <td className="py-2 text-gray-500 dark:text-gray-400">{r.unit}</td>
                    <td className="py-2 pl-2">
                      {r.pass
                        ? <CheckCircle2 size={16} className="text-emerald-500" aria-label="match" />
                        : <XCircle size={16} className="text-rose-500" aria-label="mismatch" />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="mt-4 text-xs text-gray-500 dark:text-gray-400">
            Simulated example data. Values are rounded to 2 decimals for display only; the engine never rounds.
            The line-balancing screens are built in the UI phase.
          </p>
        </section>

        <StorageSelfTestPanel />
    </div>
  );
}
